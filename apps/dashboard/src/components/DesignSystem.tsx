import type { ReactNode } from 'react';

export type SemanticTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const BADGE_CLASSES: Record<SemanticTone, string> = {
  neutral: 'border-border bg-surface-variant text-ink',
  accent: 'border-accent-border bg-primary-container text-ink',
  success: 'border-success-border bg-success-container text-success',
  warning: 'border-warning-border bg-warning-container text-warning',
  danger: 'border-danger-border bg-danger-container text-danger',
};

const ICON_CIRCLE_CLASSES: Record<SemanticTone, string> = {
  neutral: 'border-border bg-surface-variant text-ink',
  accent: 'border-accent-border bg-primary-container text-accent',
  success: 'border-success-border bg-success-container text-success',
  warning: 'border-warning-border bg-warning-container text-warning',
  danger: 'border-danger-border bg-danger-container text-danger',
};

/**
 * Exact LodgeLink brand emblem converted from public/assets/aistudio/ic_lodgelink_brand_dd933b0f.xml.
 * Colors come exclusively from CSS variables in src/index.css.
 */
export function LodgeLinkLogoMark({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M7,30.5 L32,10.5 L57,30.5"
        stroke="var(--ll-brand-mark-stroke)"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M42.5,18.9 L42.5,11.5 L50.5,11.5 L50.5,25.3"
        stroke="var(--ll-brand-mark-stroke)"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.5,27.7 L10.5,52.5 M53.5,27.7 L53.5,52.5"
        stroke="var(--ll-brand-mark-stroke)"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <path
        d="M28.5,33.5 H22.5 A5.5,5.5 0 0,0 22.5,44.5 H28.5"
        stroke="var(--ll-brand-mark-stroke)"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M35.5,33.5 H41.5 A5.5,5.5 0 0,1 41.5,44.5 H35.5"
        stroke="var(--ll-brand-mark-stroke)"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M26.2,37.3 H37.8 A1.7,1.7 0 0,1 37.8,40.7 H26.2 A1.7,1.7 0 0,1 26.2,37.3 Z"
        fill="var(--ll-brand-mark-accent)"
      />
    </svg>
  );
}

export function BrandHeader({
  title = 'LodgeLink',
  subtitle,
}: {
  title?: string;
  subtitle?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-brand-badge">
        <LodgeLinkLogoMark className="h-6 w-6" />
      </div>
      <div className="min-w-0">
        <div className="truncate text-[16px] leading-[20px] font-semibold text-ink">
          {title}
        </div>
        {subtitle ? (
          <div className="truncate text-[13px] leading-[18px] text-muted">{subtitle}</div>
        ) : null}
      </div>
    </div>
  );
}

export function StatusBadge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: SemanticTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-3 py-1 text-[12px] leading-none font-semibold ${BADGE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function TintedIconCircle({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: SemanticTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border ${ICON_CIRCLE_CLASSES[tone]} ${className}`}
    >
      {children}
    </div>
  );
}
