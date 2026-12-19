import { EventEmitter } from 'node:events';
import { type BookingStatus, type RevocationJobStep, type RevocationStep } from '@lodgelink/shared';
import { decryptToken } from '../security/crypto.js';
import { RouterError, type RouterGateway } from '../router/gateway.js';
import type { ClaimedRevocationJob, ExpiredBooking, WorkerRepository } from './repository.js';

export const ACTIVATION_INTERVAL_MS = 10_000;
export const EXPIRY_INTERVAL_MS = 5_000;
export const REVOCATION_INTERVAL_MS = 5_000;
export const JOB_LEASE_MS = 5 * 60_000;
export const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 5 * 60_000] as const;
const MAX_JOBS_PER_PASS = 100;

const REVOCATION_STEPS: readonly RevocationStep[] = [
  'block_guest',
  'end_calls',
  'disable_user',
  'drop_sessions',
  'drop_cookies',
  'drop_hosts',
  'remove_user',
  'remove_scheduler',
];

export type WorkerKind = 'activation' | 'expiry' | 'revocation';

export type WorkerEvent =
  | { type: 'booking.updated'; bookingId: string; status: BookingStatus }
  | {
      type: 'provision.updated';
      bookingId: string;
      jobId: string;
      status: 'running' | 'failed_retrying' | 'done';
      errorCode?: string;
    }
  | {
      type: 'revocation.updated';
      bookingId: string;
      jobId: string;
      status: 'running' | 'verifying' | 'failed_retrying' | 'done';
      steps: RevocationJobStep[];
      errorCode?: string;
    }
  | { type: 'worker.error'; worker: WorkerKind; errorCode: string };

export interface BookingWorkersOptions {
  router: RouterGateway;
  repository: WorkerRepository;
  tokenEncryptionKeys: Readonly<Partial<Record<number, Buffer>>>;
  routerProfile: string;
  now?: () => Date;
  reportError: (worker: WorkerKind, error: unknown) => void;
}

export class BookingWorkers {
  readonly events = new EventEmitter();

  private readonly now: () => Date;
  private readonly intervals: NodeJS.Timeout[] = [];
  private readonly runningPasses = new Map<WorkerKind, Promise<void>>();
  private stopping = false;

  constructor(private readonly options: BookingWorkersOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async start(): Promise<void> {
    if (this.intervals.length > 0) {
      throw new Error('Booking workers have already started');
    }
    this.stopping = false;

    await this.runPass('expiry');
    await this.runPass('activation');
    await this.runPass('revocation');

    this.intervals.push(
      setInterval(() => this.schedulePass('activation'), ACTIVATION_INTERVAL_MS),
      setInterval(() => this.scheduleExpiryAndRevocation(), EXPIRY_INTERVAL_MS),
    );
  }

  async stop(): Promise<void> {
    this.stopping = true;
    for (const interval of this.intervals.splice(0)) {
      clearInterval(interval);
    }
    await Promise.all(this.runningPasses.values());
  }

  async processNextActivation(): Promise<boolean> {
    const now = this.now();
    const job = await this.options.repository.claimProvisionJob(
      now,
      new Date(now.getTime() - JOB_LEASE_MS),
    );
    if (!job) {
      return false;
    }
    this.events.emit('event', {
      type: 'provision.updated',
      bookingId: job.booking.id,
      jobId: job.id,
      status: 'running',
    } satisfies WorkerEvent);

    try {
      const key = this.options.tokenEncryptionKeys[job.booking.wifiTokenKeyId];
      if (!key) {
        throw new WorkerOperationError('token_encryption_key_missing');
      }
      const password = decryptToken(job.booking.wifiTokenEnc, key);
      const comment = `lodgelink:${job.booking.id}`;
      const expected = {
        sharedUsers: job.booking.deviceLimit,
        profile: this.options.routerProfile,
        comment,
        expiresAt: job.booking.checkOutAt,
      };

      await this.options.router.createGuestUser({
        username: job.booking.routerUsername,
        password,
        sharedUsers: expected.sharedUsers,
        profile: expected.profile,
        comment: expected.comment,
        expiresAt: expected.expiresAt,
      });
      const verification = await this.options.router.verifyProvisioned(
        job.booking.routerUsername,
        expected,
      );
      if (!verification.ok) {
        throw new WorkerOperationError('router_provision_verification_failed');
      }
    } catch (error) {
      const errorCode = getWorkerErrorCode(error);
      await this.options.repository.retryProvisionJob(
        job.id,
        getNextAttemptAt(this.now(), job.attempts),
        errorCode,
      );
      this.events.emit('event', {
        type: 'provision.updated',
        bookingId: job.booking.id,
        jobId: job.id,
        status: 'failed_retrying',
        errorCode,
      } satisfies WorkerEvent);
      this.events.emit('event', {
        type: 'booking.updated',
        bookingId: job.booking.id,
        status: job.booking.status,
      } satisfies WorkerEvent);
      return true;
    }

    const status = await this.options.repository.completeProvisionJob(
      job.id,
      job.booking.id,
      job.booking.checkOutAt,
      this.now(),
    );
    this.events.emit('event', {
      type: 'provision.updated',
      bookingId: job.booking.id,
      jobId: job.id,
      status: 'done',
    } satisfies WorkerEvent);
    this.events.emit('event', {
      type: 'booking.updated',
      bookingId: job.booking.id,
      status,
    } satisfies WorkerEvent);
    return true;
  }

  async processNextExpiry(): Promise<boolean> {
    const expired = await this.options.repository.expireNextBooking(this.now());
    if (!expired) {
      return false;
    }
    this.emitBookingStatus(expired);
    return true;
  }

  async processNextRevocation(): Promise<boolean> {
    const now = this.now();
    const job = await this.options.repository.claimRevocationJob(
      now,
      new Date(now.getTime() - JOB_LEASE_MS),
    );
    if (!job) {
      return false;
    }

    const completedSteps = new Set(job.steps.map((entry) => entry.step));
    let currentSteps = job.steps;
    for (const step of REVOCATION_STEPS) {
      if (completedSteps.has(step)) {
        continue;
      }
      try {
        await this.performRevocationStep(step, job, this.now());
      } catch (error) {
        await this.retryRevocation(job, getWorkerErrorCode(error), currentSteps);
        return true;
      }
      currentSteps = await this.options.repository.recordRevocationStep(job.id, step, this.now());
      completedSteps.add(step);
      this.emitRevocation(job, 'running', currentSteps);
    }

    await this.options.repository.markRevocationVerifying(job.id, this.now());
    this.emitRevocation(job, 'verifying', currentSteps);
    let verification: Awaited<ReturnType<RouterGateway['verifyClean']>>;
    try {
      verification = await this.options.router.verifyClean(job.booking.routerUsername);
    } catch (error) {
      await this.retryRevocation(job, getWorkerErrorCode(error), currentSteps);
      return true;
    }
    if (!verification.ok) {
      await this.retryRevocation(job, 'router_cleanup_verification_failed', [], true);
      return true;
    }

    currentSteps = await this.options.repository.recordRevocationStep(
      job.id,
      'verify_clean',
      this.now(),
    );
    await this.options.repository.completeRevocationJob(job.id, job.booking.id, this.now());
    this.emitRevocation(job, 'done', currentSteps);
    this.emitBookingStatus({ bookingId: job.booking.id, status: 'closed' });
    return true;
  }

  private async performRevocationStep(
    step: RevocationStep,
    job: ClaimedRevocationJob,
    now: Date,
  ): Promise<void> {
    switch (step) {
      case 'block_guest':
        await this.options.repository.revokeGuestSessions(job.booking.id, now);
        return;
      case 'end_calls':
        await this.options.repository.endActiveCalls(job.booking.id, now);
        return;
      case 'disable_user':
        await this.options.router.disableGuestUser(job.booking.routerUsername);
        return;
      case 'drop_sessions':
        await this.options.router.dropActiveSessions(job.booking.routerUsername);
        return;
      case 'drop_cookies':
        await this.options.router.dropCookies(job.booking.routerUsername);
        return;
      case 'drop_hosts':
        await this.options.router.dropHosts(job.booking.routerUsername);
        return;
      case 'remove_user':
        await this.options.router.removeGuestUser(job.booking.routerUsername);
        return;
      case 'remove_scheduler':
        await this.options.router.removeScheduler(job.booking.routerUsername);
        return;
      case 'verify_clean':
        return;
    }
  }

  private async retryRevocation(
    job: ClaimedRevocationJob,
    errorCode: string,
    steps = job.steps,
    resetSteps = false,
  ): Promise<void> {
    await this.options.repository.retryRevocationJob(
      job.id,
      getNextAttemptAt(this.now(), job.attempts),
      errorCode,
      resetSteps,
    );
    this.emitRevocation(job, 'failed_retrying', steps, errorCode);
  }

  private emitBookingStatus(expired: ExpiredBooking): void {
    this.events.emit('event', {
      type: 'booking.updated',
      bookingId: expired.bookingId,
      status: expired.status,
    } satisfies WorkerEvent);
  }

  private emitRevocation(
    job: ClaimedRevocationJob,
    status: Extract<WorkerEvent, { type: 'revocation.updated' }>['status'],
    steps: RevocationJobStep[],
    errorCode?: string,
  ): void {
    this.events.emit('event', {
      type: 'revocation.updated',
      bookingId: job.booking.id,
      jobId: job.id,
      status,
      steps,
      ...(errorCode ? { errorCode } : {}),
    } satisfies WorkerEvent);
  }

  private scheduleExpiryAndRevocation(): void {
    this.schedulePass('expiry');
    this.schedulePass('revocation');
  }

  private schedulePass(worker: WorkerKind): void {
    if (this.stopping || this.runningPasses.has(worker)) {
      return;
    }
    const pass = this.runPass(worker)
      .catch((error: unknown) => {
        this.events.emit('event', {
          type: 'worker.error',
          worker,
          errorCode: getWorkerErrorCode(error),
        } satisfies WorkerEvent);
        this.options.reportError(worker, error);
      })
      .finally(() => {
        this.runningPasses.delete(worker);
      });
    this.runningPasses.set(worker, pass);
  }

  private async runPass(worker: WorkerKind): Promise<void> {
    for (let processed = 0; processed < MAX_JOBS_PER_PASS && !this.stopping; processed += 1) {
      const hasWork =
        worker === 'activation'
          ? await this.processNextActivation()
          : worker === 'expiry'
            ? await this.processNextExpiry()
            : await this.processNextRevocation();
      if (!hasWork) {
        return;
      }
    }
  }
}

export function getNextAttemptAt(now: Date, attempts: number): Date {
  const delayIndex = Math.max(0, Math.min(attempts - 1, RETRY_DELAYS_MS.length - 1));
  return new Date(now.getTime() + (RETRY_DELAYS_MS[delayIndex] ?? RETRY_DELAYS_MS[0]));
}

function getWorkerErrorCode(error: unknown): string {
  if (error instanceof WorkerOperationError) {
    return error.code;
  }
  if (error instanceof RouterError) {
    return `router_${error.kind}`;
  }
  return 'worker_operation_failed';
}

class WorkerOperationError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'WorkerOperationError';
  }
}
