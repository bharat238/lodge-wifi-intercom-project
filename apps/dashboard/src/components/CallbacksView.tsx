import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, PhoneIncoming, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/staff-api.ts';
import { isServerUnavailable } from '../api.ts';
import type { CallbackItem } from '../types.ts';
import { formatIstDateTime } from '../utils/format.ts';

type CallbackFilter = 'open' | 'done' | 'all';

export const CallbacksView: React.FC = () => {
  const [callbacks, setCallbacks] = useState<CallbackItem[]>([]);
  const [filter, setFilter] = useState<CallbackFilter>('open');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await authFetch('/api/callbacks');
      const payload = (await response.json()) as {
        callbacks?: CallbackItem[];
        error?: { message?: string };
      };
      if (!response.ok) {
        throw new Error(payload.error?.message ?? 'Unable to load callbacks.');
      }
      setCallbacks(Array.isArray(payload.callbacks) ? payload.callbacks : []);
    } catch (err) {
      setError(
        isServerUnavailable(err)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : err instanceof Error
            ? err.message
            : 'Unable to load callbacks.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  const filtered = useMemo(() => {
    if (filter === 'all') return callbacks;
    return callbacks.filter((entry) => entry.status === filter);
  }, [callbacks, filter]);

  const openCount = callbacks.filter((entry) => entry.status === 'open').length;

  async function handleMarkDone(callback: CallbackItem) {
    setBusyId(callback.id);
    setError(null);
    try {
      const response = await authFetch(`/api/callbacks/${callback.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'done' }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(payload?.error?.message ?? 'Unable to update the callback.');
      }
      await load();
    } catch (err) {
      setError(
        isServerUnavailable(err)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : err instanceof Error
            ? err.message
            : 'Unable to update the callback.',
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Callbacks</h1>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Guests who could not reach reception and asked for a callback
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--surface-variant)] w-fit">
        {(['open', 'done', 'all'] as const).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold capitalize transition-colors ${
              filter === id
                ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {id === 'open' ? `Open (${openCount})` : id === 'done' ? 'Done' : 'All'}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
      ) : error ? (
        <div className="p-6 rounded-xl border border-[var(--danger)] bg-[var(--danger-bg)] flex items-center justify-between">
          <span className="text-sm text-[var(--danger)]">{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-center space-y-1.5">
          <PhoneIncoming className="w-5 h-5 mx-auto text-[var(--muted)]" />
          <p className="text-base font-semibold">No callbacks</p>
          <p className="text-sm text-[var(--muted)]">
            Callback requests raised from guest rooms appear here.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                <th className="py-3 px-4">Room</th>
                <th className="py-3 px-4">Guest</th>
                <th className="py-3 px-4">Raised At</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-sm">
              {filtered.map((callback) => (
                <tr key={callback.id}>
                  <td className="py-3 px-4 font-mono-tabular font-semibold">
                    Room {callback.roomNumber}
                  </td>
                  <td className="py-3 px-4 font-medium">{callback.guestName}</td>
                  <td className="py-3 px-4 font-mono-tabular text-[var(--muted)]">
                    {formatIstDateTime(callback.createdAt)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold ${
                        callback.status === 'open'
                          ? 'bg-[var(--warning-bg)] text-[var(--warning)]'
                          : 'bg-[var(--success-bg)] text-[var(--success)]'
                      }`}
                    >
                      {callback.status === 'open' ? 'Open' : 'Done'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    {callback.status === 'open' ? (
                      <button
                        type="button"
                        onClick={() => void handleMarkDone(callback)}
                        disabled={busyId === callback.id}
                        className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)] disabled:opacity-40"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{busyId === callback.id ? 'Saving...' : 'Mark Done'}</span>
                      </button>
                    ) : (
                      <span className="text-xs text-[var(--muted)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
