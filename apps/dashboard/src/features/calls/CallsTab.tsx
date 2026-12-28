import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { StatusBadge, type SemanticTone } from '../../components/DesignSystem';
import { EmptyState, ErrorState, TableSkeleton } from '../../components/StatePanels';
import { useAppContext } from '../../contexts/AppContext';
import { callConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { CallDoc } from '../../firebase/types';
import { formatDateTime, formatDurationSeconds } from '../../lib/dateFormat';
import { useCalls } from './CallContext';

const STATUS_LABELS: Record<CallDoc['status'], string> = {
  ringing: 'Ringing',
  answered: 'Answered',
  ended: 'Ended',
  declined: 'Declined',
  missed: 'Missed',
};

const STATUS_TONES: Record<CallDoc['status'], SemanticTone> = {
  ringing: 'warning',
  answered: 'success',
  ended: 'neutral',
  declined: 'danger',
  missed: 'danger',
};

const DIRECTION_LABELS: Record<CallDoc['direction'], string> = {
  guest_to_reception: 'Incoming',
  reception_to_guest: 'Outgoing',
};

export function CallsTab() {
  const { online, serverNowMs } = useAppContext();
  const { liveCallDocs } = useCalls();

  const [history, setHistory] = useState<CallDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCalls = useCallback(async () => {
    const services = getFirebaseServices();
    if (!services) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const q = query(
        collection(services.db, 'calls').withConverter(callConverter),
        orderBy('createdAt', 'desc'),
        limit(20),
      );
      const snapshot = await getDocs(q);
      setHistory(snapshot.docs.map((d) => d.data()));
    } catch (err) {
      setError(getUserFacingErrorMessage(err, 'Could not load call history.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCalls();
  }, [loadCalls]);

  const mergedCalls = useMemo(() => {
    const byId = new Map<string, CallDoc>();
    for (const c of liveCallDocs) {
      byId.set(c.id, c);
    }
    for (const c of history) {
      if (!byId.has(c.id)) {
        byId.set(c.id, c);
      }
    }
    return Array.from(byId.values())
      .sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
      .slice(0, 20);
  }, [liveCallDocs, history]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="ll-eyebrow text-accent">Intercom</p>
          <h1 className="ll-headline mt-1 text-ink">Calls</h1>
          <p className="mt-1 text-[14px] leading-[20px] text-muted">
            Last 20 intercom calls. Start an outgoing call from any active stay on the Stays tab.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadCalls()}
          disabled={loading || !online}
          className="ll-btn-secondary min-h-[42px] px-4 text-[14px]"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <TableSkeleton rows={4} label="Loading calls..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadCalls()} />
      ) : mergedCalls.length === 0 ? (
        <EmptyState
          title="No calls yet"
          description="Incoming guest calls ring automatically at the top of the screen. Place outgoing calls from the Stays tab."
        />
      ) : (
        <div className="overflow-hidden rounded-[18px] border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-border text-left text-[14px] leading-[20px]">
              <thead className="bg-surface-variant text-muted">
                <tr>
                  <th scope="col" className="ll-eyebrow px-5 py-3.5">
                    Room
                  </th>
                  <th scope="col" className="ll-eyebrow px-4 py-3.5">
                    Direction
                  </th>
                  <th scope="col" className="ll-eyebrow px-4 py-3.5">
                    Status
                  </th>
                  <th scope="col" className="ll-eyebrow px-4 py-3.5">
                    Time
                  </th>
                  <th scope="col" className="ll-eyebrow px-5 py-3.5 text-right">
                    Duration
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {mergedCalls.map((call) => {
                  const startMs = call.createdAt.toMillis();
                  const endMs = call.endedAt?.toMillis();
                  const durationSec =
                    endMs && startMs > 0
                      ? Math.max(0, Math.floor((endMs - startMs) / 1000))
                      : call.status === 'answered' && startMs > 0
                        ? Math.max(0, Math.floor((serverNowMs - startMs) / 1000))
                        : null;

                  return (
                    <tr key={call.id} className="transition-colors hover:bg-surface-variant">
                      <td className="px-5 py-4 font-semibold text-ink">
                        {call.roomNumber.trim() ? `Room ${call.roomNumber.trim()}` : 'No room label'}
                      </td>
                      <td className="px-4 py-4 text-ink">
                        {DIRECTION_LABELS[call.direction]}
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge tone={STATUS_TONES[call.status]}>
                          {STATUS_LABELS[call.status]}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-4 font-mono text-[13px] text-muted tabular-nums">
                        {startMs > 0 ? formatDateTime(startMs) : 'Just now'}
                      </td>
                      <td className="px-5 py-4 text-right font-mono text-[13px] text-ink tabular-nums">
                        {durationSec !== null ? formatDurationSeconds(durationSec) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
