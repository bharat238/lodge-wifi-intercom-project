import type { RouterHealthResponse } from '@lodgelink/shared';

export type RouterHealth = RouterHealthResponse;
export type RouterErrorKind = 'unreachable' | 'auth' | 'not_found' | 'conflict' | 'unknown';

export class RouterError extends Error {
  constructor(
    readonly kind: RouterErrorKind,
    readonly retryable: boolean,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'RouterError';
  }
}

export interface CreateGuestUserInput {
  username: string;
  password: string;
  sharedUsers: number;
  profile: string;
  comment: string;
  expiresAt: Date;
}

export type ProvisionedGuestUserExpectation = Pick<
  CreateGuestUserInput,
  'sharedUsers' | 'profile' | 'comment' | 'expiresAt'
>;

export interface GuestUserState {
  id: string;
  username: string;
  disabled: boolean;
  sharedUsers: number;
  profile: string;
  server: string;
  comment: string;
}

export interface ActiveSession {
  id: string;
  username: string;
  mac: string | null;
  ip: string | null;
}

export interface RouterCookie {
  id: string;
  username: string;
  mac: string | null;
}

export interface RouterHost {
  id: string;
  username: string | null;
  mac: string | null;
  ip: string | null;
}

export interface VerifyResult {
  ok: boolean;
  problems: string[];
}

export const routerUsernamePattern = /^r[a-z0-9]{1,10}$/;

export function assertRouterUsername(username: string): void {
  if (!routerUsernamePattern.test(username)) {
    throw new RouterError('unknown', false, 'Invalid router username');
  }
}

export function containsControlCharacters(value: string): boolean {
  return Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && (codePoint < 0x20 || codePoint === 0x7f);
  });
}

export interface RouterGateway {
  ping(): Promise<RouterHealth>;
  createGuestUser(input: CreateGuestUserInput): Promise<void>;
  getGuestUser(username: string): Promise<GuestUserState | null>;
  setGuestUserExpiry(username: string, expiresAt: Date): Promise<void>;
  disableGuestUser(username: string): Promise<void>;
  removeGuestUser(username: string): Promise<void>;
  removeScheduler(username: string): Promise<void>;
  listActiveSessions(username: string): Promise<ActiveSession[]>;
  dropActiveSessions(username: string): Promise<number>;
  listCookies(username: string): Promise<RouterCookie[]>;
  dropCookies(username: string): Promise<number>;
  listHosts(username?: string): Promise<RouterHost[]>;
  dropHosts(username: string): Promise<number>;
  verifyClean(username: string): Promise<VerifyResult>;
  verifyProvisioned(
    username: string,
    expected: ProvisionedGuestUserExpectation,
  ): Promise<VerifyResult>;
}
