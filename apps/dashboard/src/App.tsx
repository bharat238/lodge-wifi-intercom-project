import { useEffect, useMemo, useState } from 'react';
import { NotConfiguredScreen } from './components/NotConfiguredScreen';
import { LoadingState, OfflineBanner } from './components/StatePanels';
import { TodaySummary } from './components/TodaySummary';
import { TopBar, type AppTab } from './components/TopBar';
import { AppProvider, useAppContext } from './contexts/AppContext';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import { LoginScreen } from './features/auth/LoginScreen';
import { CallBars } from './features/calls/CallBars';
import { CallProvider, useCalls } from './features/calls/CallContext';
import { CallsTab } from './features/calls/CallsTab';
import { NetworksTab } from './features/networks/NetworksTab';
import { RequestsTab } from './features/requests/RequestsTab';
import { useOpenRequests } from './features/requests/useOpenRequests';
import { CheckInTab } from './features/stays/CheckInTab';
import { StaysTab } from './features/stays/StaysTab';
import { useStays } from './features/stays/useStays';
import { runtimeConfig } from './firebase/config';
import type { StayDoc } from './firebase/types';
import { computeTodaySummary } from './lib/dashboardSummary';
import { useWakeLock } from './lib/useWakeLock';

function DashboardShell() {
  const { isManagerOrAdmin } = useAuth();
  const { online, serverNowMs } = useAppContext();
  const { startOutgoingCall, callState } = useCalls();
  const openRequests = useOpenRequests();
  const staysState = useStays(true);

  const [activeTab, setActiveTab] = useState<AppTab>('checkin');

  // Keep reception screen awake when supported
  useWakeLock(true);

  // Guard manager/admin-only tab if role changes
  useEffect(() => {
    if (activeTab === 'networks' && !isManagerOrAdmin) {
      setActiveTab('checkin');
    }
  }, [activeTab, isManagerOrAdmin]);

  const todaySummary = useMemo(
    () =>
      computeTodaySummary(
        staysState.stays.map((stay) => ({
          checkInMs: stay.checkInAt.toMillis(),
          checkOutMs: stay.checkOutAt.toMillis(),
          status: stay.status,
        })),
        openRequests.requests.length,
        serverNowMs,
      ),
    [staysState.stays, openRequests.requests.length, serverNowMs],
  );

  const handleStartCall = (stay: StayDoc) => {
    void startOutgoingCall(stay);
  };

  return (
    <div className="min-h-screen bg-background text-ink">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        openRequestsCount={openRequests.requests.length}
      />

      <div className="flex min-h-screen min-w-0 flex-col md:pl-64">
        <main className="w-full flex-1 space-y-6 px-5 py-6 md:px-8 md:py-8">
          <CallBars />
          {!online ? <OfflineBanner /> : null}

          <TodaySummary
            activeStays={todaySummary.activeStays}
            openRequests={todaySummary.openRequests}
            checkOutsToday={todaySummary.checkOutsToday}
            staysLoading={staysState.loading}
            staysError={staysState.error}
            requestsLoading={openRequests.loading}
            requestsError={openRequests.error}
            onSelectTab={setActiveTab}
          />

          {activeTab === 'checkin' ? <CheckInTab /> : null}
          {activeTab === 'stays' ? (
            <StaysTab
              stays={staysState.stays}
              loading={staysState.loading}
              error={staysState.error}
              onRetry={staysState.retry}
              onStartCall={handleStartCall}
              callBusy={callState !== 'idle'}
            />
          ) : null}
          {activeTab === 'requests' ? (
            <RequestsTab
              requests={openRequests.requests}
              guestNames={openRequests.guestNames}
              loading={openRequests.loading}
              error={openRequests.error}
              onRetry={openRequests.retry}
            />
          ) : null}
          {activeTab === 'calls' ? <CallsTab /> : null}
          {activeTab === 'networks' && isManagerOrAdmin ? <NetworksTab /> : null}
        </main>
      </div>
    </div>
  );
}

function AuthenticatedApp() {
  const { staff, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-5 py-8">
        <div className="w-full max-w-[440px]">
          <LoadingState message="Checking staff session..." />
        </div>
      </div>
    );
  }

  if (!staff) {
    return <LoginScreen />;
  }

  return (
    <CallProvider>
      <DashboardShell />
    </CallProvider>
  );
}

export default function App() {
  if (!runtimeConfig.firebase) {
    return <NotConfiguredScreen missingEnvKeys={runtimeConfig.missingEnvKeys} />;
  }

  return (
    <AuthProvider>
      <AppProvider>
        <AuthenticatedApp />
      </AppProvider>
    </AuthProvider>
  );
}
