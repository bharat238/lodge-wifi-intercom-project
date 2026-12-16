import React, { useMemo, useState } from 'react';
import { PhoneIncoming, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CallLogItem, CallOutcome, RoomWithBooking } from '../types.ts';
import { formatDurationSeconds, formatIstDateTime } from '../utils/format.ts';

interface CallsViewProps {
  calls: CallLogItem[];
  rooms: RoomWithBooking[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onCallSimulated: () => void;
}

export const CallsView: React.FC<CallsViewProps> = ({
  calls,
  rooms,
  loading,
  error,
  onRetry,
  onCallSimulated,
}) => {
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  const [simulating, setSimulating] = useState(false);

  const activeRooms = rooms.filter(
    (r) => r.activeBooking && r.activeBooking.status === 'active',
  );
  const [selectedBookingId, setSelectedBookingId] = useState<number>(
    activeRooms[0]?.activeBooking?.id ?? 0,
  );

  const filtered = useMemo(() => {
    if (filter === 'missed') {
      return calls.filter((c) => c.outcome === 'MISSED' || c.outcome === 'BUSY');
    }
    return calls;
  }, [calls, filter]);

  function outcomeLabel(outcome: CallOutcome): { text: string; className: string } {
    switch (outcome) {
      case 'ANSWERED':
        return {
          text: 'Answered',
          className: 'bg-[var(--success-bg)] text-[var(--success)]',
        };
      case 'MISSED':
        return {
          text: 'Missed',
          className: 'bg-[var(--danger-bg)] text-[var(--danger)]',
        };
      case 'DECLINED':
        return {
          text: 'Declined',
          className: 'bg-[var(--surface-variant)] text-[var(--muted)]',
        };
      case 'BUSY':
        return {
          text: 'Busy (Missed)',
          className: 'bg-[var(--warning-bg)] text-[var(--warning)]',
        };
      case 'ENDED_AT_CHECKOUT':
        return {
          text: 'Ended at Checkout',
          className: 'bg-[var(--surface-variant)] text-[var(--muted)]',
        };
    }
  }

  async function handleSimulateIncomingCall() {
    const targetId = selectedBookingId || activeRooms[0]?.activeBooking?.id;
    if (!targetId) return;
    setSimulating(true);
    try {
      await authFetch('/api/simulator/call', {
        method: 'POST',
        body: JSON.stringify({ bookingId: targetId }),
      });
      onCallSimulated();
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calls &amp; Missed Calls</h1>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Room-to-reception WebRTC intercom log · No audio recordings stored
          </p>
        </div>

        {activeRooms.length > 0 && (
          <div className="flex items-center gap-2">
            <select
              aria-label="Room to test call from"
              value={selectedBookingId || activeRooms[0]?.activeBooking?.id}
              onChange={(e) => setSelectedBookingId(Number(e.target.value))}
              className="min-h-[44px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium"
            >
              {activeRooms.map((r) => (
                <option key={r.id} value={r.activeBooking!.id}>
                  Room {r.roomNumber} · {r.activeBooking!.guestName}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={simulating}
              onClick={handleSimulateIncomingCall}
              className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 whitespace-nowrap"
            >
              <PhoneIncoming className="w-4 h-4" />
              <span>{simulating ? 'Ringing...' : 'Test Room Call'}</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-variant)] w-fit">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition-colors ${
            filter === 'all'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          All Calls ({calls.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('missed')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition-colors ${
            filter === 'missed'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Missed ({calls.filter((c) => c.outcome === 'MISSED' || c.outcome === 'BUSY').length})
        </button>
      </div>

      {loading ? (
        <div className="h-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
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
          <p className="text-base font-semibold">No calls recorded</p>
          <p className="text-sm text-[var(--muted)]">
            Calls initiated from guest rooms appear here with duration and outcome.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                <th className="py-3 px-4">Room</th>
                <th className="py-3 px-4">Guest Name</th>
                <th className="py-3 px-4">Start Time</th>
                <th className="py-3 px-4 text-right">Duration</th>
                <th className="py-3 px-4">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-sm">
              {filtered.map((call) => {
                const badge = outcomeLabel(call.outcome);
                return (
                  <tr key={call.id}>
                    <td className="py-3 px-4 font-mono-tabular font-semibold">
                      Room {call.roomNumber}
                    </td>
                    <td className="py-3 px-4 font-medium">{call.guestName}</td>
                    <td className="py-3 px-4 font-mono-tabular text-[var(--muted)]">
                      {formatIstDateTime(call.startedAt)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">
                      {formatDurationSeconds(call.durationSeconds)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold ${badge.className}`}
                      >
                        {badge.text}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
