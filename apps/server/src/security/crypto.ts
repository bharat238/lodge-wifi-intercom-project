import * as crypto from 'node:crypto';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const AES_KEY_BYTES = 32;
const AES_NONCE_BYTES = 12;
const AES_TAG_BYTES = 16;
const ARGON2_MEMORY_KIB = 19_456;
const ARGON2_PASSES = 2;
const ARGON2_PARALLELISM = 2;
const ARGON2_TAG_BYTES = 32;
const ARGON2_MAX_MEMORY_KIB = 262_144;
const ARGON2_MAX_PASSES = 10;

function getArgon2(): NonNullable<typeof crypto.argon2> {
  const argon2 = crypto.argon2;
  if (typeof argon2 !== 'function') {
    throw new Error('Argon2id requires Node.js 24.7.0 or newer');
  }
  return argon2;
}

function assertAesKey(key: Buffer): void {
  if (key.length !== AES_KEY_BYTES) {
    throw new Error('AES-256-GCM key must be exactly 32 bytes');
  }
}

function decodeBase64(value: string): Buffer {
  const decoded = Buffer.from(value, 'base64');
  if (decoded.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) {
    throw new Error('Invalid Argon2id hash encoding');
  }
  return decoded;
}

export function randomCode(length: number): string {
  if (!Number.isInteger(length) || length < 1 || length > 128) {
    throw new Error('Code length must be an integer between 1 and 128');
  }

  return Array.from({ length }, () =>
    CODE_ALPHABET.charAt(crypto.randomInt(CODE_ALPHABET.length)),
  ).join('');
}

export function randomToken(byteLength = 32): string {
  if (!Number.isInteger(byteLength) || byteLength < 16 || byteLength > 1024) {
    throw new Error('Token byte length must be an integer between 16 and 1024');
  }

  return crypto.randomBytes(byteLength).toString('base64url');
}

export function sha256(value: string | Buffer): Buffer {
  return crypto.createHash('sha256').update(value).digest();
}

export function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function encryptToken(plainText: string, key: Buffer): Buffer {
  assertAesKey(key);

  const nonce = crypto.randomBytes(AES_NONCE_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);

  return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]);
}

export function decryptToken(encrypted: Buffer, key: Buffer): string {
  assertAesKey(key);
  if (encrypted.length < AES_NONCE_BYTES + AES_TAG_BYTES) {
    throw new Error('Invalid AES-256-GCM payload');
  }

  const nonce = encrypted.subarray(0, AES_NONCE_BYTES);
  const tag = encrypted.subarray(encrypted.length - AES_TAG_BYTES);
  const ciphertext = encrypted.subarray(AES_NONCE_BYTES, encrypted.length - AES_TAG_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export async function hashPassword(password: string): Promise<string> {
  const argon2 = getArgon2();
  if (password.length === 0) {
    throw new Error('Password must not be empty');
  }

  const salt = crypto.randomBytes(16);
  const digest = await new Promise<Buffer>((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        parallelism: ARGON2_PARALLELISM,
        tagLength: ARGON2_TAG_BYTES,
        memory: ARGON2_MEMORY_KIB,
        passes: ARGON2_PASSES,
      },
      (error, key) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(key);
      },
    );
  });

  return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString('base64').replace(/=+$/, '')}$${digest.toString('base64').replace(/=+$/, '')}`;
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  const argon2 = getArgon2();
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(
      encodedHash,
    );

  if (!match) {
    return false;
  }

  const [, memoryText, passesText, parallelismText, saltText, digestText] = match;
  if (
    memoryText === undefined ||
    passesText === undefined ||
    parallelismText === undefined ||
    saltText === undefined ||
    digestText === undefined
  ) {
    return false;
  }
  const memory = Number(memoryText);
  const passes = Number(passesText);
  const parallelism = Number(parallelismText);
  const salt = decodeBase64(saltText);
  const expected = decodeBase64(digestText);

  if (
    memory < ARGON2_MEMORY_KIB ||
    memory > ARGON2_MAX_MEMORY_KIB ||
    passes < ARGON2_PASSES ||
    passes > ARGON2_MAX_PASSES ||
    parallelism < ARGON2_PARALLELISM ||
    parallelism > 16 ||
    memory <= 8 * parallelism ||
    salt.length < 16 ||
    salt.length > 64 ||
    expected.length !== ARGON2_TAG_BYTES
  ) {
    return false;
  }

  const actual = await new Promise<Buffer>((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        parallelism,
        tagLength: expected.length,
        memory,
        passes,
      },
      (error, key) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(key);
      },
    );
  });

  return safeEqual(actual, expected);
}

export interface TurnCredentials {
  username: string;
  credential: string;
  ttlSec: number;
}

export function turnCredentials(
  secret: string | Buffer,
  callId: string,
  role: 'guest' | 'staff',
  ttlSec = 600,
  now = Date.now(),
  checkOutAt?: Date,
): TurnCredentials {
  const secretBytes = Buffer.isBuffer(secret) ? secret : Buffer.from(secret, 'utf8');
  if (secretBytes.length < 32) {
    throw new Error('TURN secret must contain at least 32 bytes');
  }
  if (!callId || callId.includes(':')) {
    throw new Error('Call ID must be non-empty and must not contain a colon');
  }
  if (!Number.isInteger(ttlSec) || ttlSec < 1 || ttlSec > 600 || !Number.isFinite(now)) {
    throw new Error('TURN expiry and current time must be valid');
  }
  if (role !== 'guest' && role !== 'staff') {
    throw new Error('TURN role must be guest or staff');
  }

  const nowSeconds = Math.floor(now / 1000);
  const requestedExpiry = nowSeconds + ttlSec;
  const checkoutExpiry =
    checkOutAt === undefined ? Number.POSITIVE_INFINITY : Math.floor(checkOutAt.getTime() / 1000);
  const expiry = Math.min(requestedExpiry, checkoutExpiry);
  if (!Number.isFinite(expiry) || expiry <= nowSeconds) {
    throw new Error('TURN credentials cannot extend beyond checkout');
  }

  const username = `${expiry}:${callId}:${role}`;
  const credential = crypto.createHmac('sha1', secretBytes).update(username).digest('base64');

  return { username, credential, ttlSec: expiry - nowSeconds };
}
