import React, { useMemo, useState } from 'react';
import { Plus, Search, RefreshCw, AlertCircle } from 'lucide-react';
import type { RoomWithBooking } from '../types.ts';
import { formatIstDateTime, isCheckoutTodayIst } from '../utils/format.ts';

interface RoomsViewProps {
  rooms: RoomWithBooking[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenCheckIn: (roomId?: string) => void;
  onSelectBooking: (bookingId: string) => void;
}

type RoomFilter = 'all' | 'active' | 'vacant' | 'today' | 'revoking';

export const RoomsView: React.FC<RoomsViewProps> = ({
  rooms,
  loading,
  error,
  onRetry,
  onOpenCheckIn,
  onSelectBooking,
}) => {
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [search, setSearch] = useState('');

  const activeRooms = rooms.filter((r) => r.isActive);

  const counts = useMemo(() => {
    let active = 0;
    let vacant = 0;
    let today = 0;
    let revoking = 0;
    for (const r of activeRooms) {
      if (!r.activeBooking) {
        vacant++;
      } else {
        if (r.activeBooking.status === 'revoking') revoking++;
        else active++;
        if (isCheckoutTodayIst(r.activeBooking.checkOutAt)) today++;
      }
    }
    return { total: activeRooms.length, active, vacant, today, revoking };
  }, [activeRooms]);

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRooms.filter((r) => {
      if (filter === 'vacant' && r.activeBooking) return false;
      if (filter === 'active' && (!r.activeBooking || r.activeBooking.status === 'revoking')) {
        return false;
      }
      if (filter === 'revoking' && r.activeBooking?.status !== 'revoking') return false;
      if (
        filter === 'today' &&
        (!r.activeBooking || !isCheckoutTodayIst(r.activeBooking.checkOutAt))
      ) {
        return false;
      }
      if (q) {
        const matchRoom = r.roomNumber.toLowerCase().includes(q);
        const matchGuest = r.activeBooking?.guestName.toLowerCase().includes(q) ?? false;
        const matchPhone = r.activeBooking?.guestPhone.toLowerCase().includes(q) ?? false;
        return matchRoom || matchGuest || matchPhone;
      }
      return true;
    });
  }, [activeRooms, filter, search]);

  function getStatusMeta(r: RoomWithBooking) {
    if (!r.activeBooking) {
      return {
        label: 'Vacant',
        textClass: 'text-[var(--muted)]',
        bgClass: 'bg-[var(--surface-variant)]',
      };
    }
    switch (r.activeBooking.status) {
      case 'revoking':
        return {
          label: 'Revocation Pending',
          textClass: 'text-[var(--danger)]',
          bgClass: 'bg-[var(--danger-bg)]',
        };
      case 'provisioning':
        return {
          label: 'Provisioning',
          textClass: 'text-[var(--warning)]',
          bgClass: 'bg-[var(--warning-bg)]',
        };
      default:
        return {
          label: 'Active',
          textClass: 'text-[var(--success)]',
          bgClass: 'bg-[var(--success-bg)]',
        };
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Rooms &amp; Check-In</h1>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            {counts.active} active · {counts.vacant} vacant · {counts.today} checkout today
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenCheckIn()}
          className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>New check in</span>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-variant)]">
          {(
            [
              { id: 'all', label: `All (${counts.total})` },
              { id: 'active', label: `Active (${counts.active})` },
              { id: 'vacant', label: `Vacant (${counts.vacant})` },
              { id: 'today', label: `Today (${counts.today})` },
              ...(counts.revoking > 0
                ? [{ id: 'revoking', label: `Revoking (${counts.revoking})` }]
                : []),
            ] as Array<{ id: RoomFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[36px] px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search room or guest..."
            aria-label="Search rooms or guests"
            className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--ink)]"
          />
        </div>
      </div>

      {/* Loading / Error / Empty / Table */}
      {loading ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-14 px-4 flex items-center gap-4">
              <div className="h-4 w-16 rounded bg-[var(--surface-variant)] animate-pulse" />
              <div className="h-4 w-44 rounded bg-[var(--surface-variant)] animate-pulse" />
              <div className="h-4 w-32 rounded bg-[var(--surface-variant)] animate-pulse ml-auto" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="p-6 rounded-xl border border-[var(--danger)] bg-[var(--danger-bg)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm text-[var(--danger)]">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="p-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-center space-y-3">
          <p className="text-base font-semibold">No matching rooms</p>
          <p className="text-sm text-[var(--muted)]">
            Adjust your filter or search query, or check in a new guest.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilter('all');
              setSearch('');
            }}
            className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-variant)]"
          >
            Show All Rooms
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                <th className="py-3 px-4">Room</th>
                <th className="py-3 px-4">Guest Name</th>
                <th className="py-3 px-4">Checkout Time</th>
                <th className="py-3 px-4 text-right">Devices</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-sm">
              {filteredRooms.map((r) => {
                const status = getStatusMeta(r);
                const dueToday = r.activeBooking
                  ? isCheckoutTodayIst(r.activeBooking.checkOutAt)
                  : false;

                return (
                  <tr key={r.id} className="hover:bg-[var(--surface-variant)]/50 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono-tabular font-semibold text-base">
                        {r.roomNumber}
                      </div>
                      <div className="text-xs text-[var(--muted)]">{r.roomType}</div>
                    </td>

                    <td className="py-3 px-4">
                      {r.activeBooking ? (
                        <div>
                          <p className="font-semibold">{r.activeBooking.guestName}</p>
                          <p className="text-xs font-mono-tabular text-[var(--muted)]">
                            {r.activeBooking.guestPhone}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[var(--muted)]">Available for check-in</span>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap font-mono-tabular">
                      {r.activeBooking ? (
                        <div className="flex items-center gap-2">
                          <span>{formatIstDateTime(r.activeBooking.checkOutAt)}</span>
                          {dueToday && (
                            <span className="px-2 py-0.5 rounded text-xs font-semibold bg-[var(--warning-bg)] text-[var(--warning)]">
                              Today
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right font-mono-tabular whitespace-nowrap">
                      {r.activeBooking ? (
                        <span>
                          {r.activeBooking.connectedDevices}/{r.activeBooking.deviceLimit}
                        </span>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold ${status.bgClass} ${status.textClass}`}
                      >
                        {status.label}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {r.activeBooking ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (r.activeBooking) onSelectBooking(r.activeBooking.id);
                          }}
                          className="min-h-[40px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-variant)]"
                        >
                          Manage Stay
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenCheckIn(r.id)}
                          className="min-h-[40px] px-3.5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold hover:opacity-90"
                        >
                          Check In
                        </button>
                      )}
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
