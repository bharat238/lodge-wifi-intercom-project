import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  LogOut,
  MessageSquare,
  Printer,
  RefreshCw,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatTokenGrouped } from '../shared/schemas.ts';
import type {
  BookingSummary,
  CallLogItem,
  GuestRequestItem,
  NetworkSessionItem,
  RevocationJobItem,
  RevocationStep,
} from '../types.ts';
import {
  formatBytes,
  formatDurationSeconds,
  formatIstDateTime,
  formatRequestLabel,
  toIsoFromIstLocalInput,
  toIstLocalInputValue,
} from '../utils/format.ts';
import { BrandMark } from './BrandMark.tsx';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { WhatsAppModal } from './WhatsAppModal.tsx';

interface BookingDetailDrawerProps {
  bookingId: number;
  liveRevocationSteps?: { bookingId: number; steps: RevocationStep[]; status: string } | null;
  onClose: () => void;
  onChanged: () => void;
}

export const BookingDetailDrawer: React.FC<BookingDetailDrawerProps> = ({
  bookingId,
  liveRevocationSteps,
  onClose,
  onChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<BookingSummary | null>(null);
  const [sessions, setSessions] = useState<NetworkSessionItem[]>([]);
  const [calls, setCalls] = useState<CallLogItem[]>([]);
  const [requests, setRequests] = useState<GuestRequestItem[]>([]);
  const [revocationJob, setRevocationJob] = useState<RevocationJobItem | null>(null);

  const [showExtend, setShowExtend] = useState(false);
  const [extendInput, setExtendInput] = useState('');
  const [confirmReissue, setConfirmReissue] = useState(false);
  const [confirmCheckout, setConfirmCheckout] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [showWhatsApp, setShowWhatsApp] = useState(false);

  const fetchDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/bookings/${bookingId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load booking details.');
      setBooking(data.booking);
      setSessions(data.sessions ?? []);
      setCalls(data.calls ?? []);
      setRequests(data.requests ?? []);
      setRevocationJob(data.revocationJob ?? null);
      if (data.booking?.checkOutAt) {
        setExtendInput(toIstLocalInputValue(data.booking.checkOutAt));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load booking.');
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  useEffect(() => {
    void fetchDetail();
  }, [fetchDetail]);

  const effectiveSteps: RevocationStep[] | null =
    liveRevocationSteps && liveRevocationSteps.bookingId === bookingId
      ? liveRevocationSteps.steps
      : revocationJob?.steps ?? null;

  async function handleExtendStay(e: React.FormEvent) {
    e.preventDefault();
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await authFetch(`/api/bookings/${bookingId}/extend`, {
        method: 'POST',
        body: JSON.stringify({ checkOutAt: toIsoFromIstLocalInput(extendInput) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to extend stay.');
      setShowExtend(false);
      await fetchDetail();
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to extend stay.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleReissueCode() {
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await authFetch(`/api/bookings/${bookingId}/reissue-code`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reissue activation code.');
      setConfirmReissue(false);
      await fetchDetail();
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reissue code.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCheckout() {
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await authFetch(`/api/bookings/${bookingId}/checkout`, {
        method: 'POST',
      });
      const data = await res.json();
      setConfirmCheckout(false);
      if (!res.ok) {
        setActionError(
          data.job?.errorMessage ||
            data.error ||
            'Router could not verify clean state. Retry when MikroTik link is restored.',
        );
      }
      await fetchDetail();
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Checkout verification failed.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleRetryRevocation() {
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await authFetch(`/api/health/router/retry/${bookingId}`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.job?.errorMessage || data.error || 'Router retry failed.');
      }
      await fetchDetail();
      onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/45 flex justify-end"
        role="dialog"
        aria-modal="true"
        aria-label="Booking details"
      >
        <div className="w-full max-w-2xl h-full bg-[var(--surface)] text-[var(--ink)] border-l border-[var(--border)] overflow-y-auto p-6 md:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border)]">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">
                {booking ? `Room ${booking.roomNumber} · ${booking.guestName}` : 'Booking Detail'}
              </h2>
              {booking && (
                <p className="text-xs text-[var(--muted)] mt-1">
                  {booking.roomType} · {booking.guestPhone} · Status:{' '}
                  <span className="font-semibold text-[var(--ink)] capitalize">
                    {booking.status === 'revoking' ? 'Revocation Pending' : booking.status}
                  </span>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] rounded-lg border border-[var(--border)] flex items-center justify-center hover:bg-[var(--surface-variant)]"
              aria-label="Close booking details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {loading ? (
            <div className="space-y-4">
              <div className="h-24 rounded-lg bg-[var(--surface-variant)] animate-pulse" />
              <div className="h-40 rounded-lg bg-[var(--surface-variant)] animate-pulse" />
            </div>
          ) : error || !booking ? (
            <div className="p-4 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)] text-sm">
              {error || 'Booking could not be loaded.'}
            </div>
          ) : (
            <>
              {actionError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)] text-sm"
                >
                  {actionError}
                </div>
              )}

              {/* Stay & Wi-Fi Summary */}
              <div
                id="print-slip-root"
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-5 space-y-4"
              >
                <div className="hidden print:flex items-center justify-between border-b border-[#E5E1D8] pb-3 mb-3">
                  <div className="flex items-center gap-2">
                    <BrandMark className="w-5 h-5" />
                    <span className="font-bold">Magvig Lodge · Kumta</span>
                  </div>
                  <span className="font-mono-tabular font-bold">Room {booking.roomNumber}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-center">
                  <div className="space-y-2.5 text-sm">
                    <div className="flex flex-wrap gap-x-6 gap-y-1">
                      <div>
                        <span className="text-xs text-[var(--muted)] block">Check-In</span>
                        <span className="font-mono-tabular font-medium">
                          {formatIstDateTime(booking.checkInAt)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-[var(--muted)] block">Check-Out</span>
                        <span className="font-mono-tabular font-medium">
                          {formatIstDateTime(booking.checkOutAt)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-[var(--muted)] block">Devices</span>
                        <span className="font-mono-tabular font-medium">
                          {booking.connectedDevices}/{booking.deviceLimit}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <span className="text-xs text-[var(--muted)] block">Wi-Fi Token</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular font-bold text-base">
                            {formatTokenGrouped(booking.wifiToken)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(booking.wifiToken);
                              setCopiedToken(true);
                              window.setTimeout(() => setCopiedToken(false), 1600);
                            }}
                            className="p-1.5 rounded border border-[var(--border)] hover:bg-[var(--surface-variant)]"
                            aria-label="Copy Wi-Fi token"
                          >
                            {copiedToken ? (
                              <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-[var(--muted)] block">
                          Activation Code {booking.activationCodeUsed ? '(Used)' : '(Unused)'}
                        </span>
                        <span className="font-mono-tabular font-bold text-base">
                          {booking.activationCode}
                        </span>
                      </div>
                    </div>
                  </div>

                  <QrCodeCanvas
                    value={
                      booking.guestPortalUrl ??
                      `https://get.magvig.lodgelink.in/s#${booking.activationCode}`
                    }
                    size={104}
                    label={`Stay QR for Room ${booking.roomNumber}`}
                  />
                </div>
              </div>

              {/* Action Buttons */}
              {booking.status === 'active' && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowExtend((v) => !v)}
                    className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
                  >
                    <CalendarClock className="w-4 h-4" />
                    <span>Extend Stay</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReissue(true)}
                    className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>Reissue Code</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWhatsApp(true)}
                    className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Send on WhatsApp</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Slip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCheckout(true)}
                    className="min-h-[44px] px-4 rounded-lg bg-[var(--danger)] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 ml-auto"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Check Out</span>
                  </button>
                </div>
              )}

              {/* Extend Stay Form */}
              {showExtend && booking.status === 'active' && (
                <form
                  onSubmit={handleExtendStay}
                  className="p-4 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] flex flex-wrap items-end gap-3"
                >
                  <div className="flex-1 min-w-[220px]">
                    <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                      New Checkout Time (IST)
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={extendInput}
                      onChange={(e) => setExtendInput(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-mono-tabular"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold disabled:opacity-50"
                  >
                    {actionLoading ? 'Updating...' : 'Save New Checkout'}
                  </button>
                </form>
              )}

              {/* Reissue Confirmation */}
              {confirmReissue && (
                <div className="p-4 rounded-lg border border-[var(--warning)] bg-[var(--warning-bg)] space-y-3">
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    Reissue Activation Code?
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    This invalidates the previous code ({booking.activationCode}) and
                    issues a fresh single-use code.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReissue(false)}
                      className="min-h-[40px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleReissueCode}
                      className="min-h-[40px] px-3.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold"
                    >
                      {actionLoading ? 'Generating...' : 'Confirm Reissue'}
                    </button>
                  </div>
                </div>
              )}

              {/* Checkout Verification Confirmation */}
              {confirmCheckout && (
                <div className="p-4 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] space-y-3">
                  <p className="text-sm font-semibold text-[var(--danger)]">
                    Confirm Check-Out &amp; MikroTik Wi-Fi Revocation
                  </p>
                  <p className="text-xs text-[var(--ink)]">
                    This will end active intercom calls, block the guest app session,
                    disconnect all devices for Room {booking.roomNumber}, and verify a clean
                    state on the MikroTik router.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmCheckout(false)}
                      className="min-h-[40px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={handleCheckout}
                      className="min-h-[40px] px-4 rounded-lg bg-[var(--danger)] text-white text-xs font-semibold"
                    >
                      {actionLoading ? 'Revoking on Router...' : 'Confirm & Verify Checkout'}
                    </button>
                  </div>
                </div>
              )}

              {/* Step-by-step Router Revocation Progress */}
              {effectiveSteps && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">
                      MikroTik Checkout Verification Steps
                    </h3>
                    {booking.status === 'revoking' && (
                      <button
                        type="button"
                        disabled={actionLoading}
                        onClick={handleRetryRevocation}
                        className="min-h-[40px] px-3.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry Verification</span>
                      </button>
                    )}
                  </div>

                  <div className="rounded-lg border border-[var(--border)] divide-y divide-[var(--border)]">
                    {effectiveSteps.map((step, idx) => (
                      <div
                        key={step.key}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {step.status === 'done' ? (
                            <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" />
                          ) : step.status === 'failed' ? (
                            <AlertTriangle className="w-4 h-4 text-[var(--danger)] shrink-0" />
                          ) : (
                            <span className="w-4 h-4 rounded-full border border-[var(--border)] inline-block shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium">
                              0{idx + 1}. {step.label}
                            </p>
                            {step.detail && (
                              <p className="text-[var(--muted)] truncate">{step.detail}</p>
                            )}
                          </div>
                        </div>
                        <span
                          className={`font-semibold capitalize whitespace-nowrap ${
                            step.status === 'done'
                              ? 'text-[var(--success)]'
                              : step.status === 'failed'
                              ? 'text-[var(--danger)]'
                              : 'text-[var(--muted)]'
                          }`}
                        >
                          {step.status === 'done' ? 'Verified' : step.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Connected Devices */}
              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold">
                  Hotspot Devices ({sessions.length})
                </h3>
                {sessions.length === 0 ? (
                  <p className="text-xs text-[var(--muted)] p-3.5 rounded-lg border border-[var(--border)]">
                    No hotspot sessions recorded yet for this booking.
                  </p>
                ) : (
                  <div className="rounded-lg border border-[var(--border)] overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[var(--surface-variant)] text-[var(--muted)]">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold">Device</th>
                          <th className="py-2.5 px-3 font-semibold">MAC / IP</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Traffic</th>
                          <th className="py-2.5 px-3 font-semibold text-right">State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {sessions.map((s) => (
                          <tr key={s.id}>
                            <td className="py-2.5 px-3 font-medium">{s.deviceLabel}</td>
                            <td className="py-2.5 px-3 font-mono-tabular text-[var(--muted)]">
                              {s.macAddress} · {s.ipAddress}
                            </td>
                            <td className="py-2.5 px-3 font-mono-tabular text-right">
                              {formatBytes(s.bytesIn + s.bytesOut)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold">
                              <span
                                className={
                                  s.isActive ? 'text-[var(--success)]' : 'text-[var(--muted)]'
                                }
                              >
                                {s.isActive ? 'Online' : 'Ended'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Requests & Calls */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Service Requests ({requests.length})</h3>
                  {requests.length === 0 ? (
                    <p className="text-xs text-[var(--muted)] p-3 rounded-lg border border-[var(--border)]">
                      No requests during this stay.
                    </p>
                  ) : (
                    <div className="rounded-lg border border-[var(--border)] divide-y divide-[var(--border)]">
                      {requests.map((r) => (
                        <div key={r.id} className="p-3 text-xs flex justify-between gap-2">
                          <div>
                            <p className="font-semibold">{formatRequestLabel(r.requestType)}</p>
                            <p className="text-[var(--muted)]">
                              {formatIstDateTime(r.createdAt)}
                            </p>
                          </div>
                          <span className="font-semibold">{r.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Intercom Calls ({calls.length})</h3>
                  {calls.length === 0 ? (
                    <p className="text-xs text-[var(--muted)] p-3 rounded-lg border border-[var(--border)]">
                      No calls logged during this stay.
                    </p>
                  ) : (
                    <div className="rounded-lg border border-[var(--border)] divide-y divide-[var(--border)]">
                      {calls.map((c) => (
                        <div key={c.id} className="p-3 text-xs flex justify-between gap-2">
                          <div>
                            <p className="font-semibold">{c.outcome}</p>
                            <p className="text-[var(--muted)]">
                              {formatIstDateTime(c.startedAt)}
                            </p>
                          </div>
                          <span className="font-mono-tabular">
                            {formatDurationSeconds(c.durationSeconds)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      </div>

      {showWhatsApp && booking && (
        <WhatsAppModal booking={booking} onClose={() => setShowWhatsApp(false)} />
      )}
    </>
  );
};
