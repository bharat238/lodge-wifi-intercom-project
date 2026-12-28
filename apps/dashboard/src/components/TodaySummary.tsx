import type { AppTab } from './TopBar';
import { StatusBadge } from './DesignSystem';

export interface TodaySummaryProps {
  activeStays: number;
  openRequests: number;
  checkOutsToday: number;
  staysLoading: boolean;
  staysError: string | null;
  requestsLoading: boolean;
  requestsError: string | null;
  onSelectTab: (tab: AppTab) => void;
}

export function TodaySummary({
  activeStays,
  openRequests,
  checkOutsToday,
  staysLoading,
  staysError,
  requestsLoading,
  requestsError,
  onSelectTab,
}: TodaySummaryProps) {
  const staysValue = staysLoading ? '—' : staysError ? 'Error' : String(activeStays);
  const requestsValue = requestsLoading ? '—' : requestsError ? 'Error' : String(openRequests);
  const checkOutsValue = staysLoading ? '—' : staysError ? 'Error' : String(checkOutsToday);
  const hasOpenRequests = !requestsLoading && !requestsError && openRequests > 0;

  return (
    <section
      aria-label="Today summary"
      className="overflow-hidden rounded-[18px] border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
        <h2 className="ll-eyebrow text-accent">Today</h2>
        <span className="text-[12px] text-muted">From loaded stays and open requests</span>
      </div>

      <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <button
          type="button"
          onClick={() => onSelectTab('stays')}
          className="flex flex-col items-start p-5 text-left transition-colors hover:bg-surface-variant"
        >
          <span className="text-[14px] font-medium text-muted">Active stays</span>
          <span className="mt-2 font-mono text-[28px] leading-[34px] font-semibold text-ink tabular-nums">
            {staysValue}
          </span>
          <span className="mt-2 text-[13px] text-muted">
            {staysLoading
              ? 'Loading stays'
              : staysError
                ? 'Could not load'
                : 'Currently checked in'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('requests')}
          className={`flex flex-col items-start p-5 text-left transition-colors ${
            hasOpenRequests ? 'bg-warning-container hover:opacity-95' : 'hover:bg-surface-variant'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span
              className={`text-[14px] font-medium ${
                hasOpenRequests ? 'text-warning' : 'text-muted'
              }`}
            >
              Open requests
            </span>
            {hasOpenRequests ? <StatusBadge tone="warning">Action needed</StatusBadge> : null}
          </div>
          <span
            className={`mt-2 font-mono text-[28px] leading-[34px] font-semibold tabular-nums ${
              hasOpenRequests ? 'text-warning' : 'text-ink'
            }`}
          >
            {requestsValue}
          </span>
          <span
            className={`mt-2 text-[13px] ${hasOpenRequests ? 'font-medium text-warning' : 'text-muted'}`}
          >
            {requestsLoading
              ? 'Loading requests'
              : requestsError
                ? 'Could not load'
                : hasOpenRequests
                  ? 'Waiting at reception'
                  : 'All caught up'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('stays')}
          className="flex flex-col items-start p-5 text-left transition-colors hover:bg-surface-variant"
        >
          <span className="text-[14px] font-medium text-muted">Check-outs today</span>
          <span className="mt-2 font-mono text-[28px] leading-[34px] font-semibold text-ink tabular-nums">
            {checkOutsValue}
          </span>
          <span className="mt-2 text-[13px] text-muted">
            {staysLoading
              ? 'Loading stays'
              : staysError
                ? 'Could not load'
                : 'Scheduled departures'}
          </span>
        </button>
      </div>
    </section>
  );
}
