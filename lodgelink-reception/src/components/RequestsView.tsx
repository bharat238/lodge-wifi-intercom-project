import React, { useMemo, useState } from 'react';
import { Check, CheckCheck, RefreshCw, Send } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { GuestRequestItem, RequestType, RoomWithBooking } from '../types.ts';
import { formatRelativeTime, formatRequestLabel } from '../utils/format.ts';

interface RequestsViewProps {
  requests: GuestRequestItem[];
  rooms: RoomWithBooking[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onUpdated: () => void;
}

export const RequestsView: React.FC<RequestsViewProps> = ({
  requests,
  rooms,
  loading,
  error,
  onRetry,
  onUpdated,
}) => {
  const [filter, setFilter] = useState<'open' | 'completed' | 'all'>('open');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showSim, setShowSim] = useState(false);

  const activeBookings = rooms
    .map((r) => (r.activeBooking && r.activeBooking.status === 'active' ? r : null))
    .filter((x): x is RoomWithBooking => x !== null);

  const [simBookingId, setSimBookingId] = useState<number>(
    activeBookings[0]?.activeBooking?.id ?? 0,
  );
  const [simType, setSimType] = useState<RequestType>('WATER_BOTTLE');
  const [simSending, setSimSending] = useState(false);

  const filtered = useMemo(() => {
    return requests.filter((r) => {
      if (filter === 'open') return r.status !== 'COMPLETED';
      if (filter === 'completed') return r.status === 'COMPLETED';
      return true;
    });
  }, [requests, filter]);

  async function updateStatus(id: number, status: 'CONFIRMED' | 'COMPLETED') {
    setBusyId(id);
    try {
      const res = await authFetch(`/api/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        onUpdated();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleSimulateRequest(e: React.FormEvent) {
    e.preventDefault();
    const targetId = simBookingId || activeBookings[0]?.activeBooking?.id;
    if (!targetId) return;
    setSimSending(true);
    try {
      const res = await authFetch('/api/simulator/request', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: targetId,
          requestType: simType,
        }),
      });
      if (res.ok) {
        setShowSim(false);
        onUpdated();
      }
    } finally {
      setSimSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Guest Service Requests</h1>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Live requests pushed from guests on LodgeLink Android
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeBookings.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!simBookingId && activeBookings[0]?.activeBooking) {
                  setSimBookingId(activeBookings[0].activeBooking.id);
                }
                setShowSim((v) => !v);
              }}
              className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-variant)] whitespace-nowrap"
            >
              Simulate Guest Request
            </button>
          )}
        </div>
      </div>

      {showSim && activeBookings.length > 0 && (
        <form
          onSubmit={handleSimulateRequest}
          className="p-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
              Active Room
            </label>
            <select
              value={simBookingId || activeBookings[0]?.activeBooking?.id}
              onChange={(e) => setSimBookingId(Number(e.target.value))}
              className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
            >
              {activeBookings.map((r) => (
                <option key={r.id} value={r.activeBooking!.id}>
                  Room {r.roomNumber} · {r.activeBooking!.guestName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
              Request Type
            </label>
            <select
              value={simType}
              onChange={(e) => setSimType(e.target.value as RequestType)}
              className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
            >
              <option value="WATER_BOTTLE">Water Bottle</option>
              <option value="FRESH_TOWELS">Fresh Towels</option>
              <option value="ROOM_CLEANING">Room Cleaning</option>
              <option value="LATE_CHECKOUT">Late Checkout</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={simSending}
            className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{simSending ? 'Sending...' : 'Send to Queue'}</span>
          </button>
        </form>
      )}

      <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-variant)] w-fit">
        {(
          [
            { id: 'open', label: 'Open Queue' },
            { id: 'completed', label: 'Completed' },
            { id: 'all', label: 'All Requests' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition-colors ${
              filter === tab.id
                ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-20 rounded-xl border border-[var(--border)] bg-[var(--surface)] animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="p-6 rounded-xl border border-[var(--danger)] bg-[var(--danger-bg)] flex items-center justify-between">
          <span className="text-sm text-[var(--danger)]">{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-center space-y-1.5">
          <p className="text-base font-semibold">No {filter === 'open' ? 'pending' : ''} requests</p>
          <p className="text-sm text-[var(--muted)]">
            Incoming guest requests for water, towels, cleaning, or late checkout appear here
            in real time.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          {filtered.map((req) => (
            <div
              key={req.id}
              className="p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="min-w-[68px] text-center px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)]">
                  <span className="text-[11px] text-[var(--muted)] block">Room</span>
                  <span className="font-mono-tabular font-bold text-base">
                    {req.roomNumber}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-semibold">
                      {formatRequestLabel(req.requestType)}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-semibold ${
                        req.status === 'COMPLETED'
                          ? 'bg-[var(--success-bg)] text-[var(--success)]'
                          : req.status === 'CONFIRMED'
                          ? 'bg-[var(--surface-variant)] text-[var(--accent)]'
                          : 'bg-[var(--warning-bg)] text-[var(--warning)]'
                      }`}
                    >
                      {req.status === 'PENDING'
                        ? 'Pending'
                        : req.status === 'CONFIRMED'
                        ? 'Confirmed'
                        : 'Done'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    {req.guestName} · {formatRelativeTime(req.createdAt)}
                    {req.note ? ` · ${req.note}` : ''}
                  </p>
                </div>
              </div>

              {req.status !== 'COMPLETED' && (
                <div className="flex items-center gap-2 shrink-0">
                  {req.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => updateStatus(req.id, 'CONFIRMED')}
                      className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)] disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                      <span>Confirm</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => updateStatus(req.id, 'COMPLETED')}
                    className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50"
                  >
                    <CheckCheck className="w-4 h-4" />
                    <span>Mark Done</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
