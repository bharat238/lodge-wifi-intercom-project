import { formatAccessCode } from './accessCode';
import { formatDateTime } from './dateFormat';
import { normalizePhone } from './phone';

export interface WelcomeMessageInput {
  hotelName: string;
  apkUrl: string;
  accessCode: string;
  checkInMs: number;
  checkOutMs: number;
}

export function buildWelcomeMessage(input: WelcomeMessageInput): string {
  const hotel = input.hotelName.trim() || 'our lodge';
  const formattedCode = formatAccessCode(input.accessCode);
  const checkInText = formatDateTime(input.checkInMs);
  const checkOutText = formatDateTime(input.checkOutMs);

  return `Welcome to ${hotel}. Install the WiFi and intercom app: ${input.apkUrl}. Open it, enter your phone number and access code ${formattedCode}. Valid from ${checkInText} to ${checkOutText}.`;
}

export function buildWhatsAppUrl(rawPhone: string, message: string): string {
  const normalizedPhone = normalizePhone(rawPhone);
  return `https://wa.me/${encodeURIComponent(normalizedPhone)}?text=${encodeURIComponent(message)}`;
}
