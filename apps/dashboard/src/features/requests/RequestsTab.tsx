import { useCallback, useEffect, useState, type ComponentType } from 'react';
import {
  Brush,
  Check,
  Clock,
  Droplets,
  Layers,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { StatusBadge, TintedIconCircle } from '../../components/DesignSystem';
import {
  EmptyState,
  ErrorState,
  FormattedErrorText,
  LoadingState,
  TableSkeleton,
} from '../../components/StatePanels';
import { useAppContext } from '../../contexts/AppContext';
import { guestRequestConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { GuestRequestDoc, GuestRequestType } from '../../firebase/types';
import { REQUEST_TYPE_LABELS } from '../../lib/constants';
import { formatDateTime, formatTimeAgo } from '../../lib/dateFormat';

export interface RequestsTabProps {
  requests: GuestRequestDoc[];
  guestNames: Record<string, string>;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

const LONG_WAIT_MS = 5 * 60 * 1000;

const REQUEST_TYPE_ICONS: Record<
  GuestRequestType,
  ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
> = {
  water_bottle: Droplets,
  towels: Layers,
  cleaning: Brush,
  other: MessageSquare,
};

export function RequestsTab({
  requests,
  guestNames,
  loading,
  error,
  onRetry,
}: RequestsTabProps) {
  const { soundEnabled, enableSound, serverNowMs, online, lookupStay } = useAppContext();

  const [markingId, setMarkingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [doneRequests, setDoneRequests] = useState<GuestRequestDoc[]>([]);
  const [doneGuestNames, setDoneGuestNames] = useState<Record<string, string>>({});
  const [doneLoading, setDoneLoading] = useState(true);
  const [doneError, setDoneError] = useState<string | null>(null);

  const loadDoneToday = useCallback(async () => {
    const services = getFirebaseServices();
    if (!services) {
      setDoneLoading(false);
      return;
    }

    setDoneLoading(true);
    setDoneError(null);
    try {
      const q = query(
        collection(services.db, 'requests').withConverter(guestRequestConverter),
        where('status', '==', 'done'),
        orderBy('doneAt', 'desc'),
        limit(20),
      );
      const snapshot = await getDocs(q);
      const docs = snapshot.docs.map((d) => d.data());
      setDoneRequests(docs);

      for (const req of docs) {
        void lookupStay(req.stayId).then((stay) => {
          if (!stay) {
            return;
          }
          setDoneGuestNames((prev) =>
            prev[req.stayId] === stay.guestName
              ? prev
              : { ...prev, [req.stayId]: stay.guestName },
          );
        });
      }
    } catch (err) {
      setDoneError(getUserFacingErrorMessage(err, 'Could not load completed requests.'));
    } finally {
      setDoneLoading(false);
    }
  }, [lookupStay]);

  useEffect(() => {
    void loadDoneToday();
  }, [loadDoneToday]);

  const handleMarkDone = async (req: GuestRequestDoc) => {
    const services = getFirebaseServices();
    if (!services) {
      return;
    }

    setMarkingId(req.id);
    setActionError(null);
    try {
      await updateDoc(doc(services.db, 'requests', req.id), {
        status: 'done',
        doneAt: serverTimestamp(),
      });
      await loadDoneToday();
    } catch (err) {
      setActionError(getUserFacingErrorMessage(err, 'Could not mark request as done.'));
    } finally {
      setMarkingId(null);
    }
  };

  return (
    <section className="space-y-6">
      <div className="space-y-4">
        <div>
          <p className="ll-eyebrow text-accent">Reception</p>
          <h1 className="ll-headline mt-1 text-ink">Requests</h1>
          <p className="mt-1 text-[14px] leading-[20px] text-muted">
            Keep this tab open on the reception computer. Do not let the computer sleep.
          </p>
        </div>

        {!soundEnabled ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-[18px] border border-warning-border bg-warning-container p-5 text-[14px] leading-[20px] text-warning"
          >
            <span className="font-semibold">
              Sound is off, requests will not be announced. Click Enable sound.
            </span>
            <button
              type="button"
              onClick={enableSound}
              className="ll-btn-primary text-[14px]"
            >
              Enable sound
            </button>
          </div>
        ) : null}

        {actionError ? (
          <div
            role="alert"
            className="break-words rounded-[18px] border border-danger-border bg-danger-container p-5 text-[14px] leading-[20px] text-danger [overflow-wrap:anywhere]"
          >
            <FormattedErrorText message={actionError} />
          </div>
        ) : null}

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="ll-title text-ink">Open requests ({requests.length})</h2>
            {requests.length > 0 ? <StatusBadge tone="warning">{requests.length} open</StatusBadge> : null}
          </div>

          {loading ? (
            <LoadingState message="Loading open requests..." />
          ) : error ? (
            <ErrorState message={error} onRetry={onRetry} />
          ) : requests.length === 0 ? (
            <EmptyState
              title="No open requests"
              description="New guest requests appear here immediately and repeat aloud every minute until marked done."
            />
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {requests.map((req) => {
                const guestName = guestNames[req.stayId] ?? 'Guest';
                const createdMs = req.createdAt.toMillis();
                const cleanRoom = req.roomNumber.trim();
                const ItemIcon = REQUEST_TYPE_ICONS[req.type];
                const waitingMs = createdMs > 0 ? Math.max(0, serverNowMs - createdMs) : 0;
                const isLongWait = waitingMs >= LONG_WAIT_MS;

                return (
                  <li
                    key={req.id}
                    className={`ll-card flex flex-col justify-between gap-5 ${
                      isLongWait ? 'border-warning-border' : 'border-border'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <span className="ll-eyebrow text-accent">
                          {cleanRoom ? 'Room' : 'Guest'}
                        </span>
                        <span className="mt-1 block font-mono text-[44px] leading-none font-semibold tracking-tight text-ink tabular-nums">
                          {cleanRoom || '—'}
                        </span>
                      </div>

                      <StatusBadge tone={isLongWait ? 'warning' : 'neutral'} className="gap-1.5 font-mono tabular-nums">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {createdMs > 0 ? formatTimeAgo(createdMs, serverNowMs) : 'Just now'}
                        </span>
                      </StatusBadge>
                    </div>

                    <div className="flex items-center gap-4 border-t border-border pt-4">
                      <TintedIconCircle tone="accent">
                        <ItemIcon className="h-6 w-6" aria-hidden={true} />
                      </TintedIconCircle>
                      <div className="min-w-0">
                        <p className="ll-title text-ink">{REQUEST_TYPE_LABELS[req.type]}</p>
                        <p className="truncate text-[14px] text-muted">{guestName}</p>
                        {req.note ? (
                          <p className="mt-1.5 text-[14px] leading-[20px] text-ink">{req.note}</p>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={markingId === req.id || !online}
                      onClick={() => void handleMarkDone(req)}
                      className="ll-btn-primary w-full"
                    >
                      <Check className="h-5 w-5" aria-hidden="true" />
                      <span>{markingId === req.id ? 'Saving...' : 'Mark done'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <div className="space-y-4 border-t border-border pt-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="ll-title text-ink">Done today (last 20)</h2>
          <button
            type="button"
            onClick={() => void loadDoneToday()}
            disabled={doneLoading || !online}
            className="ll-btn-secondary min-h-[42px] px-4 text-[14px]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {doneLoading ? (
          <TableSkeleton rows={3} label="Loading completed requests..." />
        ) : doneError ? (
          <ErrorState message={doneError} onRetry={() => void loadDoneToday()} />
        ) : doneRequests.length === 0 ? (
          <EmptyState
            title="No completed requests yet"
            description="Requests you mark as done appear here."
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
                      Guest
                    </th>
                    <th scope="col" className="ll-eyebrow px-4 py-3.5">
                      Request
                    </th>
                    <th scope="col" className="ll-eyebrow px-5 py-3.5 text-right">
                      Done at
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {doneRequests.map((req) => (
                    <tr key={req.id} className="transition-colors hover:bg-surface-variant">
                      <td className="px-5 py-4 font-mono font-semibold text-ink tabular-nums">
                        {req.roomNumber.trim() || '—'}
                      </td>
                      <td className="px-4 py-4 text-ink">
                        {doneGuestNames[req.stayId] ?? guestNames[req.stayId] ?? 'Guest'}
                      </td>
                      <td className="px-4 py-4 text-ink">
                        <div>{REQUEST_TYPE_LABELS[req.type]}</div>
                        {req.note ? (
                          <div className="mt-1 text-[13px] text-muted">{req.note}</div>
                        ) : null}
                      </td>
                      <td className="px-5 py-4 text-right font-mono text-[13px] text-muted tabular-nums">
                        {req.doneAt ? formatDateTime(req.doneAt.toMillis()) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
