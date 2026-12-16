import { formatTokenGrouped } from '../shared/schemas.ts';
import type { RequestType } from '../types.ts';

const IST_TZ = 'Asia/Kolkata';

export function formatIstDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TZ,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatIstTimeOnly(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function isCheckoutTodayIst(iso: string | Date): boolean {
  const target = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(target.getTime())) return false;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(target) === fmt.format(new Date());
}

export function getTomorrow11amIstLocalInput(): string {
  const now = new Date();
  const istNow = new Date(
    now.toLocaleString('en-US', { timeZone: IST_TZ }),
  );
  istNow.setDate(istNow.getDate() + 1);
  istNow.setHours(11, 0, 0, 0);
  const yyyy = istNow.getFullYear();
  const mm = String(istNow.getMonth() + 1).padStart(2, '0');
  const dd = String(istNow.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T11:00`;
}

export function toIsoFromIstLocalInput(localInput: string): string {
  // Treats YYYY-MM-DDTHH:mm as +05:30 IST
  if (!localInput) return new Date().toISOString();
  if (localInput.includes('+') || localInput.endsWith('Z')) return localInput;
  return new Date(`${localInput}:00+05:30`).toISOString();
}

export function toIstLocalInputValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return getTomorrow11amIstLocalInput();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function formatDurationSeconds(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatRequestLabel(type: RequestType): string {
  switch (type) {
    case 'WATER_BOTTLE':
      return 'Water Bottle';
    case 'FRESH_TOWELS':
      return 'Fresh Towels';
    case 'ROOM_CLEANING':
      return 'Room Cleaning';
    case 'LATE_CHECKOUT':
      return 'Late Checkout';
    default:
      return type;
  }
}

export function buildGuestWhatsAppText(params: {
  guestName: string;
  roomNumber: string;
  wifiSsid: string;
  wifiToken: string;
  guestPortalUrl: string;
  activationCode: string;
  checkOutAt: string;
}): string {
  const groupedToken = formatTokenGrouped(params.wifiToken);
  const checkoutFormatted = formatIstDateTime(params.checkOutAt);
  return [
    `Welcome to Magvig Lodge, Kumta — ${params.guestName} (Room ${params.roomNumber})`,
    ``,
    `Check-out: ${checkoutFormatted}`,
    `Wi-Fi Network: ${params.wifiSsid}`,
    `Wi-Fi Password: ${groupedToken}`,
    `Stay Activation Code: ${params.activationCode}`,
    `LodgeLink Stay Link: ${params.guestPortalUrl}`,
    ``,
    `Quick setup (4 steps):`,
    `1. Join Wi-Fi "${params.wifiSsid}" using password ${groupedToken}`,
    `2. Open your Stay Link above to install or open LodgeLink`,
    `3. Confirm Room ${params.roomNumber} with code ${params.activationCode}`,
    `4. Use LodgeLink to call reception or request towels, water, or cleaning`,
  ].join('\n');
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
