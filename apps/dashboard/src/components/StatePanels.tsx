import { AlertCircle, Inbox, RefreshCw, WifiOff } from 'lucide-react';
import { splitErrorMessage } from '../lib/errorText';
import { TintedIconCircle } from './DesignSystem';

export function OfflineBanner() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-[18px] border border-warning-border bg-warning-container px-5 py-4 text-[14px] leading-[20px] text-warning"
    >
      <div className="flex items-center gap-3">
        <WifiOff className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <span className="font-semibold">
          You are offline. Changes and live updates will resume when the connection returns.
        </span>
      </div>
    </div>
  );
}

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  return (
    <div
      role="status"
      className="ll-card flex flex-col items-center justify-center py-14 text-center"
    >
      <div
        className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-accent"
        aria-hidden="true"
      />
      <p className="mt-4 text-[14px] font-medium text-muted">{message}</p>
    </div>
  );
}

export function TableSkeleton({
  rows = 4,
  label = 'Loading records...',
}: {
  rows?: number;
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="overflow-hidden rounded-[18px] border border-border bg-surface"
    >
      <div className="border-b border-border bg-surface-variant px-5 py-4">
        <div className="h-3 w-36 rounded bg-border" />
      </div>
      <div className="divide-y divide-border">
        {Array.from({ length: rows }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-6 px-5 py-5">
            <div className="flex-1 space-y-2">
              <div className="h-4 w-40 rounded bg-surface-variant" />
              <div className="h-3 w-28 rounded bg-surface-variant" />
            </div>
            <div className="hidden h-4 w-24 rounded bg-surface-variant sm:block" />
            <div className="hidden h-4 w-32 rounded bg-surface-variant md:block" />
            <div className="h-9 w-24 rounded-full bg-surface-variant" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="ll-card flex flex-col items-center justify-center py-14 text-center">
      <TintedIconCircle tone="neutral">
        <Inbox className="h-6 w-6" aria-hidden="true" />
      </TintedIconCircle>
      <h3 className="ll-title mt-4 text-ink">{title}</h3>
      <p className="mt-2 max-w-md text-[14px] leading-[20px] text-muted">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="ll-btn-primary mt-6"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function FormattedErrorText({ message }: { message: string }) {
  const segments = splitErrorMessage(message);

  return (
    <span className="break-words [overflow-wrap:anywhere]">
      {segments.map((segment, index) => {
        if (segment.kind === 'link') {
          return (
            <span key={`${index}-${segment.url}`}>
              <a
                href={segment.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline underline-offset-2 hover:opacity-80"
              >
                Create index
              </a>
              {segment.trailing}
            </span>
          );
        }
        return <span key={`${index}-text`}>{segment.value}</span>;
      })}
    </span>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex w-full max-w-full flex-col items-center justify-center overflow-hidden rounded-[18px] border border-danger-border bg-danger-container p-6 text-center"
    >
      <TintedIconCircle tone="danger">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
      </TintedIconCircle>
      <h3 className="ll-title mt-4 text-danger">Unable to load data</h3>
      <p className="mt-2 w-full max-w-xl break-words text-[14px] leading-[20px] text-danger [overflow-wrap:anywhere]">
        <FormattedErrorText message={message} />
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="ll-btn-secondary mt-6"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Retry</span>
        </button>
      ) : null}
    </div>
  );
}
