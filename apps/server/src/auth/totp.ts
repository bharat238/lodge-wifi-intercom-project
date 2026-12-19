import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { decryptToken, encryptToken } from '../security/crypto.js';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export interface TotpEncryptionKeys {
  1: Buffer;
  2?: Buffer;
}

export function encryptTotpSecret(
  secret: string,
  activeKeyId: number,
  keys: TotpEncryptionKeys,
): Buffer {
  if (activeKeyId !== 1 && activeKeyId !== 2) {
    throw new Error('Active TOTP encryption key ID must be 1 or 2');
  }
  const key = activeKeyId === 1 ? keys[1] : keys[2];
  if (!key) {
    throw new Error('Active TOTP encryption key is missing');
  }
  return Buffer.concat([Buffer.from([activeKeyId]), encryptToken(secret, key)]);
}

export function decryptTotpSecret(encrypted: Buffer, keys: TotpEncryptionKeys): string {
  const keyId = encrypted[0];
  if (keyId !== 1 && keyId !== 2) {
    throw new Error('Invalid TOTP encryption key ID');
  }
  const key = keyId === 1 ? keys[1] : keys[2];
  if (!key) {
    throw new Error(`TOTP encryption key ${keyId} is missing`);
  }
  return decryptToken(encrypted.subarray(1), key);
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(20));
}

export function totpCode(secret: string, counter: number): string {
  if (!Number.isSafeInteger(counter) || counter < 0) {
    throw new Error('TOTP counter must be a non-negative safe integer');
  }

  const key = decodeBase32(secret);
  const counterBytes = Buffer.alloc(8);
  counterBytes.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(counterBytes).digest();
  const lastByte = digest.at(-1);
  if (lastByte === undefined) {
    throw new Error('TOTP HMAC returned an empty digest');
  }
  const offset = lastByte & 0x0f;
  const high = digest.at(offset);
  const next = digest.at(offset + 1);
  const third = digest.at(offset + 2);
  const fourth = digest.at(offset + 3);
  if (high === undefined || next === undefined || third === undefined || fourth === undefined) {
    throw new Error('TOTP HMAC returned an invalid digest');
  }
  const binary =
    ((high & 0x7f) << 24) | ((next & 0xff) << 16) | ((third & 0xff) << 8) | (fourth & 0xff);

  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secret: string, candidate: string, now = Date.now()): boolean {
  if (!/^\d{6}$/.test(candidate) || !Number.isFinite(now)) {
    return false;
  }

  const currentCounter = Math.floor(now / 30_000);
  const supplied = Buffer.from(candidate, 'ascii');
  for (const offset of [-1, 0, 1]) {
    const counter = currentCounter + offset;
    if (counter < 0) {
      continue;
    }
    const expected = Buffer.from(totpCode(secret, counter), 'ascii');
    if (timingSafeEqual(supplied, expected)) {
      return true;
    }
  }
  return false;
}

export function totpProvisioningUri(
  secret: string,
  username: string,
  issuer = 'LodgeLink',
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(username)}`;
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

function encodeBase32(bytes: Buffer): string {
  let accumulator = 0;
  let bits = 0;
  let output = '';

  for (const byte of bytes) {
    accumulator = (accumulator << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET.charAt((accumulator >>> bits) & 31);
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET.charAt((accumulator << (5 - bits)) & 31);
  }
  return output;
}

function decodeBase32(value: string): Buffer {
  const normalized = value.replace(/=+$/, '').toUpperCase();
  if (!/^[A-Z2-7]+$/.test(normalized)) {
    throw new Error('Invalid base32 TOTP secret');
  }

  let accumulator = 0;
  let bits = 0;
  const output: number[] = [];
  for (const character of normalized) {
    accumulator = (accumulator << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((accumulator >>> bits) & 0xff);
    }
  }
  return Buffer.from(output);
}
