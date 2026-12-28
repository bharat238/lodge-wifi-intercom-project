import {
  BellRing,
  CalendarDays,
  LogOut,
  Phone,
  UserPlus,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { useAppContext } from '../contexts/AppContext';
import { useAuth } from '../features/auth/AuthContext';
import { BrandHeader, StatusBadge } from './DesignSystem';
import { ThemeToggle } from './ThemeToggle';

export type AppTab = 'checkin' | 'stays' | 'requests' | 'calls' | 'networks';

export interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  openRequestsCount: number;
}

const ROLE_LABELS: Record<string, string> = {
  receptionist: 'Receptionist',
  manager: 'Manager',
  admin: 'Admin',
};

interface NavItem {
  id: AppTab;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  count?: number;
}

export function TopBar({ activeTab, onSelectTab, openRequestsCount }: TopBarProps) {
  const { staff, isManagerOrAdmin, logout } = useAuth();
  const {
    hotelName,
    hotelNameLoading,
    hotelNameError,
    retryHotelName,
    soundEnabled,
    enableSound,
    clockVerified,
  } = useAppContext();

  const tabs: NavItem[] = [
    { id: 'checkin', label: 'Check-in', icon: UserPlus },
    { id: 'stays', label: 'Stays', icon: CalendarDays },
    { id: 'requests', label: 'Requests', icon: BellRing, count: openRequestsCount },
    { id: 'calls', label: 'Calls', icon: Phone },
  ];

  if (isManagerOrAdmin) {
    tabs.push({ id: 'networks', label: 'WiFi networks', icon: Wifi });
  }

  const brandSubtitle = hotelNameLoading
    ? 'Loading...'
    : hotelName || 'Reception dashboard';
  const showHotelMissingNote = !hotelNameLoading && !hotelName;

  return (
    <>
      {/* Fixed left sidebar on desktop in surface color */}
      <aside
        aria-label="LodgeLink navigation"
        className="hidden border-r border-border bg-surface text-ink md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-64 md:flex-col"
      >
        <div className="border-b border-border px-5 py-5">
          <div className="flex items-center justify-between gap-2">
            <BrandHeader title="LodgeLink" subtitle={brandSubtitle} />
            <ThemeToggle />
          </div>
          {showHotelMissingNote ? (
            <p className="mt-2 text-[12px] text-muted">Hotel name not set</p>
          ) : null}
          {hotelNameError ? (
            <button
              type="button"
              onClick={retryHotelName}
              className="mt-2 text-[12px] font-semibold text-warning underline underline-offset-2"
            >
              Retry name
            </button>
          ) : null}
          {!clockVerified ? (
            <p className="mt-2 text-[12px] text-warning">clock not verified</p>
          ) : null}
        </div>

        <nav
          aria-label="Dashboard sections"
          className="flex flex-1 flex-col gap-1.5 overflow-y-auto px-4 py-5"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.id)}
                className={`flex min-h-[46px] w-full items-center justify-between gap-2 whitespace-nowrap rounded-full px-4 py-2 text-left text-[15px] transition-colors ${
                  isActive
                    ? 'bg-primary-container font-semibold text-ink'
                    : 'font-medium text-muted hover:bg-surface-variant hover:text-ink'
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isActive ? 'text-accent' : 'text-muted'}`}
                    aria-hidden={true}
                  />
                  <span className="truncate">{tab.label}</span>
                </span>
                {typeof tab.count === 'number' && tab.count > 0 ? (
                  <StatusBadge tone="warning" className="min-w-[26px] justify-center px-2 py-0.5 font-mono tabular-nums">
                    {tab.count}
                  </StatusBadge>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="space-y-4 border-t border-border px-4 py-5">
          <button
            type="button"
            onClick={enableSound}
            className={
              soundEnabled
                ? 'll-btn-secondary w-full text-[14px]'
                : 'll-btn-primary w-full text-[14px]'
            }
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{soundEnabled ? 'Sound enabled' : 'Enable sound'}</span>
          </button>

          {staff ? (
            <div className="px-2">
              <p className="truncate text-[14px] font-semibold text-ink">{staff.displayName}</p>
              <p className="text-[12px] text-muted">
                {ROLE_LABELS[staff.role] ?? staff.role}
              </p>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => void logout()}
            className="ll-btn-secondary w-full text-[14px]"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile and narrow-tablet header with horizontal tabs */}
      <header className="sticky top-0 z-30 border-b border-border bg-surface text-ink md:hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3">
          <div className="min-w-0">
            <BrandHeader title="LodgeLink" subtitle={brandSubtitle} />
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
              {staff ? (
                <span className="truncate">
                  {staff.displayName} · {ROLE_LABELS[staff.role] ?? staff.role}
                </span>
              ) : null}
              {!clockVerified ? (
                <span className="text-warning">clock not verified</span>
              ) : null}
              {hotelNameError ? (
                <button
                  type="button"
                  onClick={retryHotelName}
                  className="font-semibold text-warning underline underline-offset-2"
                >
                  Retry name
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={enableSound}
              aria-label={soundEnabled ? 'Sound enabled' : 'Enable sound'}
              className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold transition-colors ${
                soundEnabled
                  ? 'border border-border bg-primary-container text-ink'
                  : 'bg-primary text-on-primary'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <VolumeX className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {soundEnabled ? 'Sound enabled' : 'Enable sound'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-primary-container px-3 text-[13px] font-semibold text-ink"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>

        <nav
          aria-label="Dashboard sections"
          className="flex items-center gap-2 overflow-x-auto border-t border-border px-5 py-2.5"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.id)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] transition-colors ${
                  isActive
                    ? 'bg-primary-container font-semibold text-ink'
                    : 'font-medium text-muted hover:bg-surface-variant hover:text-ink'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-accent' : 'text-muted'}`}
                  aria-hidden={true}
                />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 ? (
                  <StatusBadge tone="warning" className="min-w-[22px] justify-center px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                    {tab.count}
                  </StatusBadge>
                ) : null}
              </button>
            );
          })}
        </nav>
      </header>
    </>
  );
}
