export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function isValidNormalizedPhone(normalized: string): boolean {
  return /^\d{11,15}$/.test(normalized);
}

export function validatePhoneInput(raw: string): {
  valid: boolean;
  normalized: string;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Phone number is required.' };
  }
  const normalized = normalizePhone(trimmed);
  if (normalized.length < 11) {
    return {
      valid: false,
      normalized,
      error: 'Enter a 10-digit mobile number or full number with country code.',
    };
  }
  if (normalized.length > 15) {
    return {
      valid: false,
      normalized,
      error: 'Phone number is too long (maximum 15 digits).',
    };
  }
  return { valid: true, normalized, error: null };
}
