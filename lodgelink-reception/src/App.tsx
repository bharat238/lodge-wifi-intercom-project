import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { io, type Socket } from 'socket.io-client';
import {
  AlertTriangle,
  BedDouble,
  BellRing,
  History,
  LogOut,
  Mic,
  MicOff,
  Moon,
  Phone,
  Shield,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { AdminView } from './components/AdminView.tsx';
import { BookingDetailDrawer } from './components/BookingDetailDrawer.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { CallsView } from './components/CallsView.tsx';
import { CheckInModal } from './components/CheckInModal.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { IncomingCallBar } from './components/IncomingCallBar.tsx';
import { LoginView } from './components/LoginView.tsx';
import { RequestsView } from './components/RequestsView.tsx';
import { RoomsView } from './components/RoomsView.tsx';
import {
  auth,
  authFetch,
  getActiveAuthToken,
  getStaffSessionToken,
  logOutFirebase,
  setStaffSessionToken,
} from './lib/firebase.ts';
import type {
  CallLogItem,
  GuestRequestItem,
  IncomingCallEvent,
  PendingRevocationAlert,
  RevocationStep,
  RoomWithBooking,
  RouterStateItem,
  StaffUser,
  TurnCredentials,
} from './types.ts';
import { checkMicPermission, requestMicAccess } from './utils/audio.ts';

type NavTab = 'rooms' | 'requests' | 'calls' | 'history' | 'admin';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('lodgelink_theme') === 'dark';
  });

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<StaffUser | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('rooms');
  const [micStatus, setMicStatus] = useState<'granted' | 'denied' | 'prompt' | 'unknown'>(
    'prompt',
  );

  // Core data state
  const [rooms, setRooms] = useState<RoomWithBooking[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);

  const [requests, setRequests] = useState<GuestRequestItem[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);

  const [calls, setCalls] = useState<CallLogItem[]>([]);
  const [callsLoading, setCallsLoading] = useState(true);
  const [callsError, setCallsError] = useState<string | null>(null);

  const [routerState, setRouterState] = useState<RouterStateItem | null>(null);
  const [pendingRevocations, setPendingRevocations] = useState<PendingRevocationAlert[]>([]);

  // Modals / Drawers
  const [checkInRoomId, setCheckInRoomId] = useState<number | null | undefined>(undefined);
  const [selectedBookingId, setSelectedBookingId] = useState<number | null>(null);

  // Socket & WebRTC Call state
  const [socket, setSocket] = useState<Socket | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallEvent | null>(null);
  const [activeCall, setActiveCall] = useState<{
    callId: number;
    roomNumber: string;
    guestName: string;
    turn: TurnCredentials;
  } | null>(null);
  const [liveRevocationSteps, setLiveRevocationSteps] = useState<{
    bookingId: number;
    steps: RevocationStep[];
    status: string;
  } | null>(null);

  const idleTimerRef = useRef<number | null>(null);

  // Sync dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem('lodgelink_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Listen to Firebase Auth state on boot
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (getStaffSessionToken()) {
        setAuthReady(true);
        return;
      }
      if (!fbUser) {
        setUser(null);
        setAuthReady(true);
        return;
      }
      try {
        const res = await authFetch('/api/auth/me');
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
        } else {
          setUser(null);
        }
      } catch {
        setUser(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const handleLogout = useCallback(async (reason?: string) => {
    try {
      await authFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
      setStaffSessionToken(null);
      await logOutFirebase().catch(() => undefined);
    } finally {
      setUser(null);
      setActiveCall(null);
      setIncomingCall(null);
      setSelectedBookingId(null);
      setCheckInRoomId(undefined);
      if (reason) setSessionMessage(reason);
    }
  }, []);

  // 30-minute idle timeout
  useEffect(() => {
    if (!user) return;
    const resetTimer = () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        void handleLogout('Signed out after 30 minutes of desk inactivity.');
      }, IDLE_TIMEOUT_MS);
    };

    resetTimer();
    const events = ['mousedown', 'keydown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer));
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [user, handleLogout]);

  // Prompt gently for Microphone permission after login
  useEffect(() => {
    if (!user) return;
    let active = true;
    checkMicPermission().then((state) => {
      if (active) setMicStatus(state);
    });
    return () => {
      active = false;
    };
  }, [user]);

  async function handleGrantMic() {
    try {
      const stream = await requestMicAccess();
      stream?.getTracks().forEach((t) => t.stop());
      setMicStatus('granted');
    } catch {
      setMicStatus('denied');
    }
  }

  const fetchRooms = useCallback(async () => {
    setRoomsLoading(true);
    setRoomsError(null);
    try {
      const res = await authFetch('/api/rooms');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load rooms.');
      setRooms(data.rooms ?? []);
    } catch (err) {
      setRoomsError(err instanceof Error ? err.message : 'Unable to fetch rooms.');
    } finally {
      setRoomsLoading(false);
    }
  }, []);

  const fetchRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(null);
    try {
      const res = await authFetch('/api/requests');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load requests.');
      setRequests(data.requests ?? []);
    } catch (err) {
      setRequestsError(err instanceof Error ? err.message : 'Unable to fetch requests.');
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  const fetchCalls = useCallback(async () => {
    setCallsLoading(true);
    setCallsError(null);
    try {
      const res = await authFetch('/api/calls');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load calls.');
      setCalls(data.calls ?? []);
    } catch (err) {
      setCallsError(err instanceof Error ? err.message : 'Unable to fetch calls.');
    } finally {
      setCallsLoading(false);
    }
  }, []);

  const fetchRouterHealth = useCallback(async () => {
    try {
      const res = await authFetch('/api/health/router');
      if (!res.ok) return;
      const data = await res.json();
      setRouterState(data.router ?? null);
      setPendingRevocations(data.pendingRevocations ?? []);
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  // Load workspace data when authenticated
  useEffect(() => {
    if (!user) return;
    void fetchRooms();
    void fetchRequests();
    void fetchCalls();
    void fetchRouterHealth();
  }, [user, fetchRooms, fetchRequests, fetchCalls, fetchRouterHealth]);

  // Connect Socket.IO with active token
  useEffect(() => {
    if (!user) return;
    let active = true;
    let client: Socket | null = null;

    async function connectSocket() {
      const token = await getActiveAuthToken();
      if (!active || !token) return;
      client = io({
        auth: { token },
        withCredentials: true,
      });

      client.on('call:incoming', (payload: IncomingCallEvent) => {
        setIncomingCall(payload);
      });

      client.on(
        'call:accepted',
        (payload: {
          callId: number;
          roomNumber: string;
          guestName: string;
          turn: TurnCredentials;
        }) => {
          setIncomingCall(null);
          setActiveCall(payload);
          void fetchCalls();
        },
      );

      client.on('call:ended', () => {
        setIncomingCall(null);
        setActiveCall(null);
        void fetchCalls();
      });

      client.on('call:logged', () => {
        void fetchCalls();
      });

      client.on('request:new', () => {
        void fetchRequests();
      });

      client.on('request:updated', () => {
        void fetchRequests();
      });

      client.on('booking:updated', () => {
        void fetchRooms();
        void fetchRouterHealth();
      });

      client.on(
        'booking:revoked',
        (payload: {
          bookingId: number;
          status: string;
          steps: RevocationStep[];
        }) => {
          setLiveRevocationSteps({
            bookingId: payload.bookingId,
            status: payload.status,
            steps: payload.steps,
          });
          void fetchRooms();
          void fetchRouterHealth();
        },
      );

      client.on('router:status', () => {
        void fetchRouterHealth();
      });

      setSocket(client);
    }

    void connectSocket();

    return () => {
      active = false;
      client?.disconnect();
      setSocket(null);
    };
  }, [user, fetchCalls, fetchRequests, fetchRooms, fetchRouterHealth]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-[var(--muted)]">
          <BrandMark className="w-6 h-6" />
          <span>Opening LodgeLink Reception...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        onAuthenticated={(staff) => {
          setSessionMessage(null);
          setUser(staff);
        }}
        sessionMessage={sessionMessage}
      />
    );
  }

  const openRequestsCount = requests.filter((r) => r.status !== 'COMPLETED').length;
  const missedCallsCount = calls.filter(
    (c) => c.outcome === 'MISSED' || c.outcome === 'BUSY',
  ).length;

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'rooms', label: 'Rooms', icon: <BedDouble className="w-4 h-4" /> },
    {
      id: 'requests',
      label: 'Requests',
      icon: <BellRing className="w-4 h-4" />,
      badge: openRequestsCount,
    },
    {
      id: 'calls',
      label: 'Calls',
      icon: <Phone className="w-4 h-4" />,
      badge: missedCallsCount,
    },
    { id: 'history', label: 'History', icon: <History className="w-4 h-4" /> },
    ...(user.role === 'admin'
      ? [{ id: 'admin' as const, label: 'Admin', icon: <Shield className="w-4 h-4" /> }]
      : []),
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col lg:flex-row">
      {/* Left Sidebar */}
      <aside className="w-full lg:w-[248px] shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border)] bg-[var(--surface)] flex flex-col justify-between">
        <div className="p-4 lg:p-5 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] flex items-center justify-center shrink-0">
                <BrandMark className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="font-semibold text-base tracking-tight block truncate">
                  LodgeLink
                </span>
                <span className="text-[11px] text-[var(--muted)] block truncate">
                  Magvig · Kumta
                </span>
              </div>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`min-h-[44px] px-3.5 rounded-lg text-sm font-semibold flex items-center justify-between gap-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-variant)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`font-mono-tabular tnum text-xs px-2 py-0.5 rounded ${
                        active
                          ? 'bg-white/20 text-current'
                          : 'bg-[var(--surface-variant)] text-[var(--ink)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-5 border-t border-[var(--border)] text-xs text-[var(--muted)] space-y-1">
          <p className="font-semibold text-[var(--ink)] truncate">{user.displayName}</p>
          <p className="capitalize">
            {user.role} · {user.username}
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Status Bar */}
        <header className="border-b border-[var(--border)] bg-[var(--surface)] px-4 md:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${
                routerState?.isOnline ?? true
                  ? 'border-[var(--border)] bg-[var(--success-bg)] text-[var(--success)]'
                  : 'border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)]'
              }`}
            >
              {routerState?.isOnline ?? true ? (
                <Wifi className="w-3.5 h-3.5" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" />
              )}
              <span>Router: {routerState?.isOnline ?? true ? 'Online' : 'Offline'}</span>
            </div>

            {micStatus !== 'granted' ? (
              <button
                type="button"
                onClick={handleGrantMic}
                className="min-h-[36px] px-3 rounded-lg border border-[var(--warning)] bg-[var(--warning-bg)] text-[var(--warning)] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <MicOff className="w-3.5 h-3.5" />
                <span>
                  {micStatus === 'denied'
                    ? 'Mic Blocked · Allow Audio for Calls'
                    : 'Enable Mic & Ringtone Audio'}
                </span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] text-xs font-medium text-[var(--muted)] whitespace-nowrap">
                <Mic className="w-3.5 h-3.5 text-[var(--success)]" />
                <span>Desk Audio Ready</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs text-[var(--muted)] hidden sm:inline">
              {user.displayName} · <span className="capitalize">{user.role}</span>
            </span>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)] whitespace-nowrap"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{darkMode ? 'Day' : 'Night'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)] whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </header>

        {/* Persistent Revocation Alert Banner */}
        {pendingRevocations.length > 0 && (
          <div
            role="alert"
            className="border-b border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)] px-4 md:px-8 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-sm font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {pendingRevocations.length === 1
                  ? `Pending Wi-Fi revocation for Room ${pendingRevocations[0].roomNumber} (${pendingRevocations[0].guestName}) — router verification incomplete.`
                  : `${pendingRevocations.length} rooms have pending Wi-Fi revocations awaiting MikroTik verification.`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBookingId(pendingRevocations[0].bookingId)}
              className="min-h-[36px] px-3.5 rounded-lg bg-[var(--danger)] text-white text-xs font-semibold whitespace-nowrap"
            >
              Review &amp; Retry
            </button>
          </div>
        )}

        {/* Viewport Workspace */}
        <main className="flex-1 p-4 md:p-8 max-w-[1320px] w-full mx-auto">
          {activeTab === 'rooms' && (
            <RoomsView
              rooms={rooms}
              loading={roomsLoading}
              error={roomsError}
              onRetry={() => void fetchRooms()}
              onOpenCheckIn={(roomId) => setCheckInRoomId(roomId ?? null)}
              onSelectBooking={(bookingId) => setSelectedBookingId(bookingId)}
            />
          )}

          {activeTab === 'requests' && (
            <RequestsView
              requests={requests}
              rooms={rooms}
              loading={requestsLoading}
              error={requestsError}
              onRetry={() => void fetchRequests()}
              onUpdated={() => void fetchRequests()}
            />
          )}

          {activeTab === 'calls' && (
            <CallsView
              calls={calls}
              rooms={rooms}
              loading={callsLoading}
              error={callsError}
              onRetry={() => void fetchCalls()}
              onCallSimulated={() => void fetchCalls()}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              user={user}
              routerState={routerState}
              pendingRevocations={pendingRevocations}
              onRefreshRouter={() => void fetchRouterHealth()}
              onSelectBooking={(bookingId) => setSelectedBookingId(bookingId)}
            />
          )}

          {activeTab === 'admin' && user.role === 'admin' && (
            <AdminView
              currentUser={user}
              rooms={rooms}
              onRoomsChanged={() => void fetchRooms()}
              onUserUpdated={(updated) => setUser(updated)}
            />
          )}
        </main>
      </div>

      {/* Check-In Modal */}
      {checkInRoomId !== undefined && (
        <CheckInModal
          rooms={rooms}
          preselectedRoomId={checkInRoomId}
          onClose={() => setCheckInRoomId(undefined)}
          onCheckedIn={() => {
            void fetchRooms();
            void fetchRouterHealth();
          }}
        />
      )}

      {/* Booking Detail & Verified Checkout Drawer */}
      {selectedBookingId !== null && (
        <BookingDetailDrawer
          bookingId={selectedBookingId}
          liveRevocationSteps={liveRevocationSteps}
          onClose={() => setSelectedBookingId(null)}
          onChanged={() => {
            void fetchRooms();
            void fetchRouterHealth();
            void fetchCalls();
            void fetchRequests();
          }}
        />
      )}

      {/* Global Incoming / Active Call Bar */}
      <IncomingCallBar
        socket={socket}
        incomingCall={incomingCall}
        activeCall={activeCall}
        onClearCall={() => {
          setIncomingCall(null);
          setActiveCall(null);
        }}
      />
    </div>
  );
}
