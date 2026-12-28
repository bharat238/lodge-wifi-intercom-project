export const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ACCESS_CODE_LENGTH = 10;

export function generateAccessCode(
  getRandomValues?: (array: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>,
): string {
  const rng =
    getRandomValues ??
    ((arr: Uint8Array<ArrayBuffer>) => {
      if (typeof globalThis.crypto?.getRandomValues === 'function') {
        return globalThis.crypto.getRandomValues(arr);
      }
      throw new Error('Secure random generator is unavailable in this environment.');
    });

  const alphabetLength = ACCESS_CODE_ALPHABET.length; // 32 (divides 256 evenly)
  const bytes = new Uint8Array(new ArrayBuffer(ACCESS_CODE_LENGTH));
  rng(bytes);

  let code = '';
  for (let i = 0; i < ACCESS_CODE_LENGTH; i++) {
    code += ACCESS_CODE_ALPHABET[bytes[i] % alphabetLength];
  }
  return code;
}

export function formatAccessCode(code: string): string {
  const clean = normalizeAccessCode(code);
  if (clean.length <= 5) {
    return clean;
  }
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

export function normalizeAccessCode(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

export function isValidAccessCode(code: string): boolean {
  if (code.length !== ACCESS_CODE_LENGTH) {
    return false;
  }
  for (let i = 0; i < code.length; i++) {
    if (!ACCESS_CODE_ALPHABET.includes(code[i])) {
      return false;
    }
  }
  return true;
}
