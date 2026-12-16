import React, { useState } from 'react';
import { Check, Copy, MessageSquare, Printer, X } from 'lucide-react';
import { api } from '../api.js';
import { formatTokenGrouped } from '../shared/schemas.ts';
import type { BookingSummary, RoomWithBooking } from '../types.ts';
import {
  formatIstDateTime,
  getTomorrow11amIstLocalInput,
  toIsoFromIstLocalInput,
} from '../utils/format.ts';
import { BrandMark } from './BrandMark.tsx';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { WhatsAppModal } from './WhatsAppModal.tsx';

interface CheckInModalProps {
  rooms: RoomWithBooking[];
  preselectedRoomId?: string | null;
  onClose: () => void;
  onCheckedIn: (booking: BookingSummary) => void;
}

export const CheckInModal: React.FC<CheckInModalProps> = ({
  rooms,
  preselectedRoomId,
  onClose,
  onCheckedIn,
}) => {
  const vacantRooms = rooms.filter((r) => r.isActive && !r.activeBooking);
  const initialRoomId =
    preselectedRoomId && vacantRooms.some((r) => r.id === preselectedRoomId)
      ? preselectedRoomId
      : (vacantRooms[0]?.id ?? '');

  const [roomId, setRoomId] = useState<string>(initialRoomId);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('+91');
  const [checkOutInput, setCheckOutInput] = useState(getTomorrow11amIstLocalInput);
  const [deviceLimit, setDeviceLimit] = useState<number>(2);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createdBooking, setCreatedBooking] = useState<BookingSummary | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showWhatsApp, setShowWhatsApp] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const response = await api.createBooking({
        roomId,
        guestName,
        guestPhone,
        checkOutAt: toIsoFromIstLocalInput(checkOutInput),
        deviceLimit,
      });
      const room = rooms.find((candidate) => candidate.id === roomId);
      const booking: BookingSummary = {
        ...response.booking,
        roomNumber: room?.roomNumber,
        roomType: room?.roomType,
        wifiSsid: '',
        wifiToken: response.wifiToken,
        mikrotikUsername: '',
        activationCode: response.activationCode,
        activationCodeUsed: false,
        connectedDevices: 0,
        guestPortalUrl: response.apkUrl,
      };
      setCreatedBooking(booking);
      onCheckedIn(booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  function copyValue(key: string, value: string) {
    void navigator.clipboard?.writeText(value);
    setCopiedField(key);
    window.setTimeout(() => setCopiedField(null), 1800);
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkin-modal-title"
      >
        <div className="w-full max-w-2xl rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] p-6 md:p-8 my-auto">
          <div className="flex items-start justify-between gap-4 pb-5 border-b border-[var(--border)]">
            <div>
              <h2 id="checkin-modal-title" className="text-xl font-semibold tracking-tight">
                {createdBooking ? 'Check-In Confirmed · Guest Wi-Fi Slip' : 'New Guest Check-In'}
              </h2>
              <p className="text-sm text-[var(--muted)] mt-0.5">
                {createdBooking
                  ? 'Hotspot account provisioned on MikroTik LAN router'
                  : 'Assign a vacant room, provision Wi-Fi token, and issue stay link'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] rounded-lg border border-[var(--border)] flex items-center justify-center hover:bg-[var(--surface-variant)]"
              aria-label="Close check-in dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!createdBooking ? (
            <form onSubmit={handleSubmit} className="pt-6 space-y-5">
              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)] text-sm"
                >
                  {error}
                </div>
              )}

              {vacantRooms.length === 0 ? (
                <div className="p-5 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] text-sm text-[var(--muted)]">
                  No vacant rooms are currently available. Check out an active room or add rooms in
                  Admin first.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="checkin-room"
                        className="block text-xs font-semibold text-[var(--muted)] mb-1.5"
                      >
                        Vacant Room
                      </label>
                      <select
                        id="checkin-room"
                        value={roomId}
                        onChange={(e) => setRoomId(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm text-[var(--ink)]"
                      >
                        {vacantRooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            Room {r.roomNumber} · {r.roomType} ({r.floor})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="checkin-devices"
                        className="block text-xs font-semibold text-[var(--muted)] mb-1.5"
                      >
                        Device Limit (1–5)
                      </label>
                      <select
                        id="checkin-devices"
                        value={deviceLimit}
                        onChange={(e) => setDeviceLimit(Number(e.target.value))}
                        className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm font-mono-tabular text-[var(--ink)]"
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>
                            {n} {n === 1 ? 'device' : 'devices'}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="checkin-name"
                        className="block text-xs font-semibold text-[var(--muted)] mb-1.5"
                      >
                        Guest Full Name
                      </label>
                      <input
                        id="checkin-name"
                        type="text"
                        required
                        minLength={2}
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        placeholder="e.g. Vikram Shenoy"
                        className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm text-[var(--ink)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="checkin-phone"
                        className="block text-xs font-semibold text-[var(--muted)] mb-1.5"
                      >
                        Mobile Number (India +91)
                      </label>
                      <input
                        id="checkin-phone"
                        type="tel"
                        required
                        value={guestPhone}
                        onChange={(e) => setGuestPhone(e.target.value)}
                        placeholder="+919845012345"
                        className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm font-mono-tabular text-[var(--ink)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="checkin-checkout"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1.5"
                    >
                      Expected Checkout (IST · Asia/Kolkata)
                    </label>
                    <input
                      id="checkin-checkout"
                      type="datetime-local"
                      required
                      value={checkOutInput}
                      onChange={(e) => setCheckOutInput(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm font-mono-tabular text-[var(--ink)]"
                    />
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[var(--border)]">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-variant)]"
                >
                  Cancel
                </button>
                {vacantRooms.length > 0 && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] px-5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-sm font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {submitting ? 'Provisioning Router...' : 'Complete Check-In'}
                  </button>
                )}
              </div>
            </form>
          ) : (
            <div className="pt-6 space-y-6">
              <div
                id="print-slip-root"
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-6 space-y-5"
              >
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
                  <div className="flex items-center gap-2.5">
                    <BrandMark className="w-6 h-6 text-[var(--ink)]" />
                    <div>
                      <p className="text-sm font-bold">Magvig Lodge · Kumta</p>
                      <p className="text-xs text-[var(--muted)]">LodgeLink Guest Access Slip</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-[var(--muted)]">Room</p>
                    <p className="text-2xl font-bold font-mono-tabular">
                      {createdBooking.roomNumber}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 items-center">
                  <div className="space-y-3.5">
                    <div>
                      <p className="text-xs text-[var(--muted)]">Guest</p>
                      <p className="text-base font-semibold">{createdBooking.guestName}</p>
                      <p className="text-xs font-mono-tabular text-[var(--muted)]">
                        Checkout: {formatIstDateTime(createdBooking.checkOutAt)} · Max{' '}
                        {createdBooking.deviceLimit} devices
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                        <p className="text-xs text-[var(--muted)]">Wi-Fi Network</p>
                        <p className="text-sm font-semibold mt-0.5 truncate">
                          {createdBooking.wifiSsid}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                        <p className="text-xs text-[var(--muted)]">Activation Code</p>
                        <p className="text-base font-bold font-mono-tabular tracking-wider mt-0.5">
                          {createdBooking.activationCode}
                        </p>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs text-[var(--muted)]">Wi-Fi Password Token</p>
                        <p className="text-xl font-bold font-mono-tabular tracking-widest mt-0.5">
                          {formatTokenGrouped(createdBooking.wifiToken)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyValue('token', createdBooking.wifiToken)}
                        className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
                      >
                        {copiedField === 'token' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-2">
                    <QrCodeCanvas
                      value={
                        createdBooking.guestPortalUrl ??
                        `https://get.magvig.lodgelink.in/s#${createdBooking.activationCode}`
                      }
                      size={144}
                      label={`LodgeLink activation QR for Room ${createdBooking.roomNumber}`}
                    />
                    <span className="text-[11px] text-[var(--muted)] text-center">
                      Scan for LodgeLink App
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-sm font-semibold inline-flex items-center gap-2 hover:bg-[var(--surface-variant)]"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Slip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWhatsApp(true)}
                    className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Send on WhatsApp</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-variant)]"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {showWhatsApp && createdBooking && (
        <WhatsAppModal booking={createdBooking} onClose={() => setShowWhatsApp(false)} />
      )}
    </>
  );
};
