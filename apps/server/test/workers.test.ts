import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookingStatus, RevocationJobStep, RevocationStep } from '@lodgelink/shared';
import { encryptToken } from '../src/security/crypto.js';
import { FakeRouterGateway } from '../src/router/fake.js';
import type {
  ClaimedProvisionJob,
  ClaimedRevocationJob,
  ExpiredBooking,
  WorkerBooking,
  WorkerRepository,
} from '../src/workers/repository.js';
import { BookingWorkers, getNextAttemptAt, type WorkerEvent } from '../src/workers/service.js';

const checkInAt = new Date('2027-01-15T08:00:00.000Z');
const checkOutAt = new Date('2027-01-16T05:30:00.000Z');
const bookingId = '33333333-3333-4333-8333-333333333333';
const key = Buffer.alloc(32, 7);
const wifiTokenEnc = encryptToken('LodgeWifiToken-123', key);

function makeBooking(overrides: Partial<WorkerBooking> = {}): WorkerBooking {
  return {
    id: bookingId,
    status: 'scheduled',
    checkInAt,
    checkOutAt,
    deviceLimit: 3,
    routerUsername: 'r101',
    wifiTokenEnc,
    wifiTokenKeyId: 1,
    routerProvisionedAt: null,
    ...overrides,
  };
}

class MemoryWorkerRepository implements WorkerRepository {
  booking: WorkerBooking;
  provisionStatus = 'queued';
  provisionAttempts = 0;
  provisionNextAttemptAt: Date;
  provisionLockedAt: Date | null = null;
  provisionErrorCode: string | null = null;
  revocationStatus: 'queued' | 'running' | 'verifying' | 'failed_retrying' | 'done' | null = null;
  revocationAttempts = 0;
  revocationNextAttemptAt: Date | null = null;
  revocationErrorCode: string | null = null;
  revocationSteps: RevocationJobStep[] = [];
  readonly revocationJobId = '77777777-7777-4777-8777-777777777777';
  guestSessionsRevoked = false;
  activeCallsEnded = false;

  constructor(booking = makeBooking()) {
    this.booking = booking;
    this.provisionNextAttemptAt = booking.checkInAt;
  }

  async claimProvisionJob(now: Date, staleBefore: Date): Promise<ClaimedProvisionJob | null> {
    const available =
      this.provisionStatus === 'queued' ||
      this.provisionStatus === 'failed_retrying' ||
      (this.provisionStatus === 'running' &&
        (this.provisionLockedAt === null || this.provisionLockedAt < staleBefore));
    if (
      !available ||
      this.provisionNextAttemptAt > now ||
      !['scheduled', 'provisioning', 'active'].includes(this.booking.status) ||
      this.booking.checkInAt > now ||
      this.booking.checkOutAt <= now
    ) {
      return null;
    }

    this.provisionStatus = 'running';
    this.provisionLockedAt = now;
    this.provisionAttempts += 1;
    if (this.booking.status === 'scheduled') {
      this.booking = { ...this.booking, status: 'provisioning' };
    }
    return {
      id: '88888888-8888-4888-8888-888888888888',
      attempts: this.provisionAttempts,
      booking: { ...this.booking },
    };
  }

  async expireNextBooking(now: Date): Promise<ExpiredBooking | null> {
    if (
      !['scheduled', 'provisioning', 'active'].includes(this.booking.status) ||
      this.booking.checkOutAt > now
    ) {
      return null;
    }
    if (this.booking.status === 'scheduled') {
      this.booking = { ...this.booking, status: 'closed', wifiTokenEnc: Buffer.alloc(0) };
      this.provisionStatus = 'done';
      return { bookingId: this.booking.id, status: 'closed' };
    }

    this.booking = { ...this.booking, status: 'revoking' };
    this.guestSessionsRevoked = true;
    this.activeCallsEnded = true;
    this.revocationStatus ??= 'queued';
    this.revocationNextAttemptAt ??= now;
    return { bookingId: this.booking.id, status: 'revoking' };
  }

  async completeProvisionJob(
    _jobId: string,
    _bookingId: string,
    expectedCheckOutAt: Date,
    now: Date,
  ): Promise<BookingStatus> {
    if (this.booking.checkOutAt.getTime() !== expectedCheckOutAt.getTime()) {
      this.provisionStatus = 'queued';
      this.provisionNextAttemptAt = now;
      this.provisionLockedAt = null;
      return this.booking.status;
    }
    if (this.booking.status === 'provisioning') {
      this.booking = { ...this.booking, status: 'active', routerProvisionedAt: now };
    }
    this.provisionStatus = 'done';
    this.provisionLockedAt = null;
    return this.booking.status;
  }

  async retryProvisionJob(_jobId: string, nextAttemptAt: Date, errorCode: string): Promise<void> {
    this.provisionStatus = 'failed_retrying';
    this.provisionNextAttemptAt = nextAttemptAt;
    this.provisionLockedAt = null;
    this.provisionErrorCode = errorCode;
  }

  async claimRevocationJob(now: Date, staleBefore: Date): Promise<ClaimedRevocationJob | null> {
    const available =
      this.revocationStatus === 'queued' ||
      this.revocationStatus === 'failed_retrying' ||
      ((this.revocationStatus === 'running' || this.revocationStatus === 'verifying') &&
        (this.revocationNextAttemptAt === null || this.revocationNextAttemptAt < staleBefore));
    if (
      !available ||
      this.booking.status !== 'revoking' ||
      this.revocationNextAttemptAt === null ||
      this.revocationNextAttemptAt > now
    ) {
      return null;
    }

    this.revocationStatus = 'running';
    this.revocationAttempts += 1;
    return {
      id: this.revocationJobId,
      attempts: this.revocationAttempts,
      steps: [...this.revocationSteps],
      booking: { ...this.booking },
    };
  }

  async revokeGuestSessions(): Promise<void> {
    this.guestSessionsRevoked = true;
  }

  async endActiveCalls(): Promise<void> {
    this.activeCallsEnded = true;
  }

  async recordRevocationStep(
    _jobId: string,
    step: RevocationStep,
    now: Date,
  ): Promise<RevocationJobStep[]> {
    if (!this.revocationSteps.some((entry) => entry.step === step)) {
      this.revocationSteps.push({ step, completedAt: now.toISOString() });
    }
    return [...this.revocationSteps];
  }

  async markRevocationVerifying(): Promise<void> {
    this.revocationStatus = 'verifying';
  }

  async completeRevocationJob(): Promise<void> {
    if (this.booking.status !== 'revoking') {
      throw new Error('Booking must remain revoking until router cleanup is verified');
    }
    this.booking = { ...this.booking, status: 'closed', wifiTokenEnc: Buffer.alloc(0) };
    this.revocationStatus = 'done';
  }

  async retryRevocationJob(
    _jobId: string,
    nextAttemptAt: Date,
    errorCode: string,
    resetSteps = false,
  ): Promise<void> {
    this.revocationStatus = 'failed_retrying';
    this.revocationNextAttemptAt = nextAttemptAt;
    this.revocationErrorCode = errorCode;
    if (resetSteps) {
      this.revocationSteps = [];
    }
  }
}

function createFixture(initialTime = checkInAt) {
  let now = new Date(initialTime);
  const repository = new MemoryWorkerRepository();
  const router = new FakeRouterGateway({ now: () => now });
  const worker = new BookingWorkers({
    router,
    repository,
    tokenEncryptionKeys: { 1: key },
    routerProfile: 'guest-default',
    now: () => now,
    reportError: vi.fn(),
  });
  return {
    repository,
    router,
    worker,
    currentTime: () => now,
    setTime: (value: Date) => {
      now = new Date(value);
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('booking workers', () => {
  it('activates inclusively at check-in and keeps the router expiry exclusive', async () => {
    const beforeCheckIn = new Date(checkInAt.getTime() - 1);
    const fixture = createFixture(beforeCheckIn);
    expect(await fixture.worker.processNextActivation()).toBe(false);
    expect(fixture.router.snapshot().users).toHaveLength(0);

    fixture.setTime(checkInAt);
    expect(await fixture.worker.processNextActivation()).toBe(true);
    expect(fixture.repository.booking.status).toBe('active');
    expect(fixture.router.snapshot().schedulers).toEqual([
      { username: 'r101', expiresAt: checkOutAt.toISOString() },
    ]);

    expect(
      await fixture.router.simulateLogin({ username: 'r101', password: 'LodgeWifiToken-123' }),
    ).toBe(true);
    fixture.setTime(checkOutAt);
    expect(
      await fixture.router.simulateLogin({ username: 'r101', password: 'LodgeWifiToken-123' }),
    ).toBe(false);
  });

  it('retries failed provisioning without activating and synchronizes an extension expiry', async () => {
    const fixture = createFixture();
    const events: WorkerEvent[] = [];
    fixture.worker.events.on('event', (event: WorkerEvent) => events.push(event));
    fixture.router.failNext('createGuestUser');

    expect(await fixture.worker.processNextActivation()).toBe(true);
    expect(fixture.repository.booking.status).toBe('provisioning');
    expect(fixture.repository.provisionStatus).toBe('failed_retrying');
    expect(fixture.repository.provisionErrorCode).toBe('router_unreachable');
    expect(fixture.repository.provisionNextAttemptAt).toEqual(
      new Date(checkInAt.getTime() + 5_000),
    );
    expect(
      events.filter((event) => event.type === 'provision.updated').map((event) => event.status),
    ).toEqual(['running', 'failed_retrying']);

    fixture.setTime(fixture.repository.provisionNextAttemptAt);
    expect(await fixture.worker.processNextActivation()).toBe(true);
    expect(fixture.repository.booking.status).toBe('active');
    expect(
      events.filter((event) => event.type === 'provision.updated').map((event) => event.status),
    ).toEqual(['running', 'failed_retrying', 'running', 'done']);

    const extendedCheckout = new Date(checkOutAt.getTime() + 60 * 60_000);
    fixture.repository.booking = {
      ...fixture.repository.booking,
      checkOutAt: extendedCheckout,
    };
    fixture.repository.provisionStatus = 'queued';
    fixture.repository.provisionNextAttemptAt = fixture.currentTime();
    expect(await fixture.worker.processNextActivation()).toBe(true);
    expect(fixture.router.snapshot().schedulers).toEqual([
      { username: 'r101', expiresAt: extendedCheckout.toISOString() },
    ]);
  });

  it('keeps a booking revoking until router read-back confirms cleanup', async () => {
    const fixture = createFixture();
    expect(await fixture.worker.processNextActivation()).toBe(true);
    expect(
      await fixture.router.simulateLogin({ username: 'r101', password: 'LodgeWifiToken-123' }),
    ).toBe(true);
    fixture.repository.activeCallsEnded = false;
    fixture.setTime(checkOutAt);
    fixture.router.leaveSessionAfterRemove(true);

    expect(await fixture.worker.processNextExpiry()).toBe(true);
    expect(fixture.repository.booking.status).toBe('revoking');
    expect(fixture.repository.guestSessionsRevoked).toBe(true);
    expect(fixture.repository.activeCallsEnded).toBe(true);
    expect(await fixture.worker.processNextRevocation()).toBe(true);
    expect(fixture.repository.booking.status).toBe('revoking');
    expect(fixture.repository.revocationStatus).toBe('failed_retrying');
    expect(fixture.repository.revocationErrorCode).toBe('router_cleanup_verification_failed');
    expect(fixture.repository.booking.wifiTokenEnc.length).toBeGreaterThan(0);
    expect(fixture.repository.revocationSteps).toHaveLength(0);

    fixture.router.leaveSessionAfterRemove(false);
    fixture.setTime(new Date(checkOutAt.getTime() + 5_000));
    expect(await fixture.worker.processNextRevocation()).toBe(true);
    expect(fixture.repository.booking.status).toBe('closed');
    expect(fixture.repository.revocationStatus).toBe('done');
    expect(fixture.repository.booking.wifiTokenEnc).toHaveLength(0);
    expect(fixture.repository.revocationSteps.map((step) => step.step)).toEqual([
      'block_guest',
      'end_calls',
      'disable_user',
      'drop_sessions',
      'drop_cookies',
      'drop_hosts',
      'remove_user',
      'remove_scheduler',
      'verify_clean',
    ]);
  });

  it('uses capped retry delays', () => {
    expect(getNextAttemptAt(checkInAt, 1)).toEqual(new Date(checkInAt.getTime() + 5_000));
    expect(getNextAttemptAt(checkInAt, 2)).toEqual(new Date(checkInAt.getTime() + 15_000));
    expect(getNextAttemptAt(checkInAt, 3)).toEqual(new Date(checkInAt.getTime() + 60_000));
    expect(getNextAttemptAt(checkInAt, 10)).toEqual(new Date(checkInAt.getTime() + 300_000));
  });
});
