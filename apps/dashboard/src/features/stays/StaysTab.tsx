import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  LogOut,
  Phone,
  Search,
  XCircle,
} from 'lucide-react';
import { Timestamp, doc, updateDoc } from 'firebase/firestore';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { StatusBadge, type SemanticTone } from '../../components/DesignSystem';
import {
  EmptyState,
  ErrorState,
  FormattedErrorText,
  TableSkeleton,
} from '../../components/StatePanels';
import { useAppContext } from '../../contexts/AppContext';
import { runtimeConfig } from '../../firebase/config';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import type { StayDoc } from '../../firebase/types';
import { formatAccessCode } from '../../lib/accessCode';
import { computeStayTimeProgress } from '../../lib/dashboardSummary';
import {
  formatDateTime,
  parseLocalDateTimeInput,
  toLocalDateTimeInput,
} from '../../lib/dateFormat';
import { buildWelcomeMessage, buildWhatsAppUrl } from '../../lib/messages';
import {
  formatCountdown,
  getStayBadgeStatus,
  getStayPhase,
  type StayBadgeStatus,
} from '../../lib/stayPhase';

type StayFilter = 'Active' | 'Upcoming' | 'Ended' | 'All';

export interface StaysTabProps {
  stays: StayDoc[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onStartCall: (stay: StayDoc) => void;
  callBusy: boolean;
}

const STAY_BADGE_TONE: Record<StayBadgeStatus, SemanticTone> = {
  Active: 'success',
  Upcoming: 'accent',
  Ended: 'neutral',
  Cancelled: 'danger',
};

export function StaysTab({
  stays,
  loading,
  error,
  onRetry,
  onStartCall,
  callBusy,
}: StaysTabProps) {
  const { serverNowMs, hotelName, online } = useAppContext();

  const [filter, setFilter] = useState<StayFilter>('Active');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [confirmAction, setConfirmAction] = useState<{
    kind: 'checkout' | 'cancel';
    stay: StayDoc;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [editingStay, setEditingStay] = useState<StayDoc | null>(null);
  const [editIn, setEditIn] = useState('');
  const [editOut, setEditOut] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const filteredStays = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const digitsNeedle = searchQuery.replace(/\D/g, '');

    return stays.filter((stay) => {
      const phase = getStayPhase(
        {
          checkInMs: stay.checkInAt.toMillis(),
          checkOutMs: stay.checkOutAt.toMillis(),
          status: stay.status,
        },
        serverNowMs,
      );

      if (filter === 'Active' && phase !== 'ACTIVE') {
        return false;
      }
      if (filter === 'Upcoming' && phase !== 'BEFORE') {
        return false;
      }
      if (filter === 'Ended' && phase !== 'ENDED') {
        return false;
      }

      if (!needle) {
        return true;
      }
      const nameMatches = stay.guestName.toLowerCase().includes(needle);
      const roomMatches = stay.roomNumber.toLowerCase().includes(needle);
      const phoneMatches = digitsNeedle.length > 0 && stay.guestPhone.includes(digitsNeedle);
      return nameMatches || roomMatches || phoneMatches;
    });
  }, [stays, filter, searchQuery, serverNowMs]);

  useEffect(() => {
    if (!editingStay || confirmAction) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !editSaving) {
        event.preventDefault();
        setEditingStay(null);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [editingStay, confirmAction, editSaving]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      globalThis.setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      setActionError('Could not copy the access code.');
    }
  };

  const handleConfirmSubmit = async () => {
    if (!confirmAction) {
      return;
    }
    const services = getFirebaseServices();
    if (!services) {
      return;
    }

    setConfirmBusy(true);
    setActionError(null);
    try {
      const ref = doc(services.db, 'stays', confirmAction.stay.code);
      if (confirmAction.kind === 'checkout') {
        await updateDoc(ref, {
          checkOutAt: Timestamp.fromMillis(serverNowMs),
        });
      } else {
        await updateDoc(ref, {
          status: 'cancelled',
        });
      }
      setConfirmAction(null);
    } catch (err) {
      setActionError(getUserFacingErrorMessage(err, 'Could not update stay.'));
    } finally {
      setConfirmBusy(false);
    }
  };

  const openEditDialog = (stay: StayDoc) => {
    setEditingStay(stay);
    setEditIn(toLocalDateTimeInput(stay.checkInAt.toMillis()));
    setEditOut(toLocalDateTimeInput(stay.checkOutAt.toMillis()));
    setEditError(null);
  };

  const handleSaveEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingStay) {
      return;
    }
    const services = getFirebaseServices();
    if (!services) {
      return;
    }

    const inMs = parseLocalDateTimeInput(editIn);
    const outMs = parseLocalDateTimeInput(editOut);
    if (inMs === null || outMs === null) {
      setEditError('Enter valid check-in and check-out dates and times.');
      return;
    }
    if (outMs <= inMs) {
      setEditError('Check-out must be after check-in.');
      return;
    }

    setEditSaving(true);
    setEditError(null);
    try {
      await updateDoc(doc(services.db, 'stays', editingStay.code), {
        checkInAt: Timestamp.fromMillis(inMs),
        checkOutAt: Timestamp.fromMillis(outMs),
      });
      setEditingStay(null);
    } catch (err) {
      setEditError(getUserFacingErrorMessage(err, 'Could not update stay times.'));
    } finally {
      setEditSaving(false);
    }
  };

  if (loading) {
    return (
      <section className="space-y-4">
        <div>
          <p className="ll-eyebrow text-accent">Guests</p>
          <h1 className="ll-headline mt-1 text-ink">Stays</h1>
          <p className="mt-1 text-[14px] leading-[20px] text-muted">
            Showing the 50 most recent stays. Live countdowns update automatically.
          </p>
        </div>
        <TableSkeleton rows={5} label="Loading stays..." />
      </section>
    );
  }

  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="ll-eyebrow text-accent">Guests</p>
          <h1 className="ll-headline mt-1 text-ink">Stays</h1>
          <p className="mt-1 text-[14px] leading-[20px] text-muted">
            Showing the 50 most recent stays. Live countdowns update automatically.
          </p>
        </div>

        <div className="relative w-full sm:w-80">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, phone, or room"
            aria-label="Search loaded stays by name, phone, or room"
            className="ll-input block min-h-[46px] w-full py-2 pl-10 pr-4 text-[14px]"
          />
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Filter stays by phase"
        className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-surface p-1.5"
      >
        {(['Active', 'Upcoming', 'Ended', 'All'] as const).map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={filter === option}
            onClick={() => setFilter(option)}
            className={`min-h-[38px] whitespace-nowrap rounded-full px-4 text-[14px] transition-colors ${
              filter === option
                ? 'bg-primary-container font-semibold text-ink'
                : 'font-medium text-muted hover:bg-surface-variant hover:text-ink'
            }`}
          >
            {option}
          </button>
        ))}
      </div>

      {actionError ? (
        <div
          role="alert"
          className="break-words rounded-[18px] border border-danger-border bg-danger-container p-5 text-[14px] leading-[20px] text-danger [overflow-wrap:anywhere]"
        >
          <FormattedErrorText message={actionError} />
        </div>
      ) : null}

      {filteredStays.length === 0 ? (
        <EmptyState
          title={stays.length === 0 ? 'No stays yet' : 'No matching stays'}
          description={
            stays.length === 0
              ? 'Use the Check-in tab to create your first guest stay and access code.'
              : 'Try a different filter or search query.'
          }
        />
      ) : (
        <ul className="space-y-4" aria-label="Stays list">
          {filteredStays.map((stay) => {
            const checkInMs = stay.checkInAt.toMillis();
            const checkOutMs = stay.checkOutAt.toMillis();
            const badge = getStayBadgeStatus(
              { checkInMs, checkOutMs, status: stay.status },
              serverNowMs,
            );
            const isActive = badge === 'Active';
            const isEndedOrCancelled = badge === 'Ended' || badge === 'Cancelled';
            const progress = isActive
              ? computeStayTimeProgress(checkInMs, checkOutMs, serverNowMs)
              : null;
            const timeLeftLabel =
              isActive && progress
                ? `${formatCountdown(progress.remainingMs)} left`
                : badge === 'Upcoming'
                  ? `Starts in ${formatCountdown(Math.max(0, checkInMs - serverNowMs))}`
                  : badge;

            const whatsappMessage = buildWelcomeMessage({
              hotelName,
              apkUrl: runtimeConfig.apkUrl,
              accessCode: stay.code,
              checkInMs,
              checkOutMs,
            });
            const whatsappHref = buildWhatsAppUrl(stay.guestPhone, whatsappMessage);
            const copied = copiedCode === stay.code;

            return (
              <li key={stay.code} className="ll-card">
                <div className="flex flex-col gap-5">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="ll-title break-words text-ink">{stay.guestName}</h2>
                        <StatusBadge tone={STAY_BADGE_TONE[badge]}>{badge}</StatusBadge>
                        {isActive && progress?.isEndingSoon ? (
                          <StatusBadge tone="warning">Check-out soon</StatusBadge>
                        ) : null}
                      </div>

                      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-[14px] leading-[20px] sm:grid-cols-2 xl:grid-cols-5">
                        <div>
                          <dt className="ll-eyebrow text-muted">Phone</dt>
                          <dd className="mt-1 font-mono text-[14px] text-ink tabular-nums">
                            {stay.guestPhone}
                          </dd>
                        </div>

                        <div>
                          <dt className="ll-eyebrow text-muted">Room</dt>
                          <dd className="mt-1 font-mono text-[16px] font-semibold text-ink tabular-nums">
                            {stay.roomNumber || '—'}
                          </dd>
                        </div>

                        <div>
                          <dt className="ll-eyebrow text-muted">Check-in</dt>
                          <dd className="mt-1 text-ink tabular-nums">
                            {formatDateTime(checkInMs)}
                          </dd>
                        </div>

                        <div>
                          <dt className="ll-eyebrow text-muted">Check-out</dt>
                          <dd className="mt-1 text-ink tabular-nums">
                            {formatDateTime(checkOutMs)}
                          </dd>
                        </div>

                        <div>
                          <dt className="ll-eyebrow text-muted">Time left</dt>
                          <dd className="mt-1 space-y-1.5">
                            <span
                              className={`font-mono text-[14px] tabular-nums ${
                                isActive && progress?.isEndingSoon
                                  ? 'font-semibold text-warning'
                                  : 'text-ink'
                              }`}
                            >
                              {timeLeftLabel}
                            </span>
                            {isActive && progress ? (
                              <div
                                className="h-1.5 w-full max-w-[160px] overflow-hidden rounded-full bg-surface-variant"
                                role="progressbar"
                                aria-label={`Time remaining for ${stay.guestName}`}
                                aria-valuenow={progress.remainingPercent}
                                aria-valuemin={0}
                                aria-valuemax={100}
                              >
                                <div
                                  className={`h-full rounded-full ${
                                    progress.isEndingSoon ? 'bg-warning' : 'bg-accent'
                                  }`}
                                  style={{ width: `${progress.remainingPercent}%` }}
                                />
                              </div>
                            ) : null}
                          </dd>
                        </div>
                      </dl>

                      <div className="font-mono text-[13px] text-muted tabular-nums">
                        Access code: <span className="font-semibold text-ink">{formatAccessCode(stay.code)}</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 lg:max-w-xs lg:justify-end">
                      <button
                        type="button"
                        onClick={() => onStartCall(stay)}
                        disabled={!isActive || callBusy || !online}
                        title={
                          isActive
                            ? 'Call guest intercom'
                            : 'Intercom is only available during an active stay'
                        }
                        className="ll-btn-primary min-w-[128px] flex-1 sm:flex-none lg:w-full"
                      >
                        <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Call</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-4">
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ll-btn-secondary text-[14px]"
                    >
                      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => void handleCopyCode(stay.code)}
                      className="ll-btn-secondary text-[14px]"
                    >
                      {copied ? (
                        <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                      ) : (
                        <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{copied ? 'Copied code' : 'Copy code'}</span>
                    </button>

                    {!isEndedOrCancelled ? (
                      <>
                        <button
                          type="button"
                          disabled={!online}
                          onClick={() => openEditDialog(stay)}
                          className="ll-btn-secondary text-[14px]"
                        >
                          <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Edit times</span>
                        </button>

                        <button
                          type="button"
                          disabled={!online}
                          onClick={() => setConfirmAction({ kind: 'checkout', stay })}
                          className="ll-btn-secondary text-[14px]"
                        >
                          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Check out now</span>
                        </button>

                        <button
                          type="button"
                          disabled={!online}
                          onClick={() => setConfirmAction({ kind: 'cancel', stay })}
                          className="ll-btn-danger min-h-[50px] px-5 text-[14px]"
                        >
                          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Cancel</span>
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.kind === 'checkout'
            ? `Check out ${confirmAction.stay.guestName} now?`
            : `Cancel stay for ${confirmAction?.stay.guestName ?? ''}?`
        }
        description={
          confirmAction?.kind === 'checkout'
            ? "The guest's WiFi and intercom stop immediately."
            : "This marks the stay as cancelled. The guest's WiFi and intercom stop immediately."
        }
        confirmLabel={confirmAction?.kind === 'checkout' ? 'Check out now' : 'Cancel stay'}
        destructive
        busy={confirmBusy}
        onConfirm={() => void handleConfirmSubmit()}
        onCancel={() => setConfirmAction(null)}
      />

      {editingStay ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-stay-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-5"
          onClick={(event) => {
            if (event.target === event.currentTarget && !editSaving) {
              setEditingStay(null);
            }
          }}
        >
          <form onSubmit={handleSaveEdit} className="ll-card w-full max-w-md">
            <p className="ll-eyebrow text-accent">Stay window</p>
            <h2 id="edit-stay-title" className="ll-title mt-1 text-ink">
              Edit stay times
            </h2>
            <p className="mt-1 text-[14px] text-muted">
              {editingStay.guestName}
              {editingStay.roomNumber ? ` · Room ${editingStay.roomNumber}` : ''}
            </p>

            <div className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="edit-checkin"
                  className="block text-[14px] font-semibold text-ink"
                >
                  Check-in
                </label>
                <input
                  id="edit-checkin"
                  type="datetime-local"
                  required
                  value={editIn}
                  onChange={(e) => setEditIn(e.target.value)}
                  className="ll-input mt-2 block min-h-[48px] w-full px-3.5 py-2 tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-checkout"
                  className="block text-[14px] font-semibold text-ink"
                >
                  Check-out
                </label>
                <input
                  id="edit-checkout"
                  type="datetime-local"
                  required
                  value={editOut}
                  onChange={(e) => setEditOut(e.target.value)}
                  className="ll-input mt-2 block min-h-[48px] w-full px-3.5 py-2 tabular-nums"
                />
              </div>
            </div>

            {editError ? (
              <p role="alert" className="mt-4 text-[14px] font-medium text-danger">
                {editError}
              </p>
            ) : null}

            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingStay(null)}
                disabled={editSaving}
                className="ll-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="ll-btn-primary"
              >
                {editSaving ? 'Saving...' : 'Save times'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
