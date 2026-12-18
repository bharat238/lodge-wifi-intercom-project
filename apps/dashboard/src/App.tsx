import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_NAME, SOCKET_EVENTS } from '@lodgelink/shared';
import type {
  AuthMeResponse,
  CallAcceptedPayload,
  CallIncomingPayload,
  GuestRequestEventPayload,
  RoomWithBooking as SharedRoomWithBooking,
} from '@lodgelink/shared';
import { io, type Socket } from 'socket.io-client';
import { ApiError, api, isServerUnavailable } from './api.js';
import { authFetch } from './lib/staff-api.js';
import { AdminView } from './components/AdminView.js';
import { BookingDetailDrawer } from './components/BookingDetailDrawer.js';
import { BrandMark } from './components/BrandMark.js';
import { CallbacksView } from './components/CallbacksView.js';
import { CallsView } from './components/CallsView.js';
import { CheckInModal } from './components/CheckInModal.js';
import { HistoryView } from './components/HistoryView.js';
import { IncomingCallBar } from './components/IncomingCallBar.js';
import { JobsView } from './components/JobsView.js';
import { LoginView } from './components/LoginView.js';
import { PasswordChangeView } from './components/PasswordChangeView.js';
import { ReportsView } from './components/ReportsView.js';
import { RequestsView } from './components/RequestsView.js';
import { RoomsView } from './components/RoomsView.js';
import type {
  CallLogItem,
  GuestRequestItem,
  IncomingCallEvent,
  RoomWithBooking,
  RouterStateItem,
  StaffUser,
  TurnCredentials,
} from './types.js';

type NavTab =
  'rooms' | 'requests' | 'calls' | 'callbacks' | 'history' | 'reports' | 'jobs' | 'admin';

function mapRooms(rooms: SharedRoomWithBooking[]): RoomWithBooking[] {
  return rooms.map((room) => ({
    id: room.id,
    roomNumber: room.number,
    floor: room.floor === null || room.floor === undefined ? 'Not set' : String(room.floor),
    roomType: room.roomType === 'Deluxe' || room.roomType === 'Suite' ? room.roomType : 'Standard',
    isActive: room.active,
    notes: '',
    createdAt: room.createdAt ?? '',
    activeBooking: room.currentBooking
      ? {
          id: room.currentBooking.id,
          roomId: room.currentBooking.roomId,
          roomNumber: room.currentBooking.roomNumber,
          roomType: room.roomType ?? undefined,
          floor: room.floor === null || room.floor === undefined ? undefined : String(room.floor),
          guestName: room.currentBooking.guestName,
          guestPhone: room.currentBooking.guestPhone,
          wifiSsid: '',
          wifiToken: '',
          mikrotikUsername: '',
          activationCode: '',
          activationCodeUsed: false,
          deviceLimit: room.currentBooking.deviceLimit,
          status: room.currentBooking.status,
          checkInAt: room.currentBooking.checkInAt,
          checkOutAt: room.currentBooking.checkOutAt,
          closedAt: room.currentBooking.closedAt,
          connectedDevices: room.currentBooking.activeDevices,
        }
      : null,
  }));
}

function mapStaff(staff: AuthMeResponse): StaffUser {
  return {
    id: staff.staff.id,
    uid: staff.staff.id,
    email: undefined,
    username: staff.staff.username,
    displayName: staff.staff.username,
    role: staff.staff.role,
    totpEnabled: false,
    isActive: staff.staff.active,
    isLocked: false,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: staff.staff.createdAt ?? '',
  };
}

function mapEventRequest(payload: GuestRequestEventPayload): GuestRequestItem {
  const createdAt = new Date(payload.request.createdAtMillis).toISOString();
  return {
    id: payload.request.id,
    bookingId: payload.bookingId,
    roomNumber: payload.roomLabel.replace(/^room\s*/i, '') || payload.roomLabel,
    guestName: 'Guest',
    requestType: payload.request.type,
    note: '',
    status: payload.request.status === 'CANCELLED' ? 'COMPLETED' : payload.request.status,
    createdAt,
    updatedAt: createdAt,
  };
}

function upsertRequest(list: GuestRequestItem[], item: GuestRequestItem): GuestRequestItem[] {
  const index = list.findIndex((entry) => entry.id === item.id);
  if (index === -1) {
    return [item, ...list];
  }
  const next = list.slice();
  next[index] = { ...next[index], ...item };
  return next;
}

export default function App() {
  const [darkMode, setDarkMode] = useState(
    () => window.localStorage.getItem('lodgelink_theme') === 'dark',
  );
  const [session, setSession] = useState<AuthMeResponse | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [rooms, setRooms] = useState<RoomWithBooking[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [requests, setRequests] = useState<GuestRequestItem[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [calls, setCalls] = useState<CallLogItem[]>([]);
  const [routerState, setRouterState] = useState<RouterStateItem | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('rooms');
  const [checkInRoomId, setCheckInRoomId] = useState<string | null | undefined>(undefined);
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallEvent | null>(null);
  const incomingCallRef = useRef<IncomingCallEvent | null>(null);
  const [activeCall, setActiveCall] = useState<{
    callId: string;
    roomNumber: string;
    guestName: string;
    turn: TurnCredentials;
  } | null>(null);

  useEffect(() => {
    incomingCallRef.current = incomingCall;
  }, [incomingCall]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem('lodgelink_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const fetchRooms = useCallback(async () => {
    setRoomsLoading(true);
    setRoomsError(null);
    try {
      const result = await api.listRooms();
      setRooms(mapRooms(result.rooms));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSession(null);
      }
      setRoomsError(
        isServerUnavailable(error)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : error instanceof Error
            ? error.message
            : 'Unable to load rooms.',
      );
    } finally {
      setRoomsLoading(false);
    }
  }, []);

  const fetchRouterHealth = useCallback(async () => {
    try {
      const response = await authFetch('/api/health/router');
      if (!response.ok) {
        setRouterState(null);
        return;
      }
      const health = (await response.json()) as {
        status: 'online' | 'offline' | 'degraded';
        checkedAt: string;
      };
      setRouterState({
        id: 'router-health',
        isOnline: health.status === 'online',
        routerHost: 'lodge.lan',
        ssid: '',
        guestPortalBaseUrl: '',
        lastReconcileAt: health.checkedAt,
        activeHotspotUsers: 0,
        notes: health.status,
      });
    } catch {
      setRouterState(null);
    }
  }, []);

  const fetchCalls = useCallback(async () => {
    try {
      const result = await api.listCalls();
      setCalls(
        result.calls.map((call) => ({
          id: call.id,
          bookingId: call.bookingId,
          roomNumber: call.roomNumber,
          guestName: 'Guest',
          startedAt: call.startedAt,
          answeredAt: call.answeredAt,
          endedAt: call.endedAt,
          durationSeconds:
            call.answeredAt && call.endedAt
              ? Math.max(
                  0,
                  Math.floor(
                    (new Date(call.endedAt).getTime() - new Date(call.answeredAt).getTime()) / 1000,
                  ),
                )
              : 0,
          outcome:
            call.status === 'missed'
              ? 'MISSED'
              : call.status === 'declined'
                ? 'DECLINED'
                : call.status === 'busy'
                  ? 'BUSY'
                  : call.endReason === 'revoked'
                    ? 'ENDED_AT_CHECKOUT'
                    : 'ANSWERED',
        })),
      );
    } catch {
      setCalls([]);
    }
  }, []);

  const fetchRequests = useCallback(async () => {
    setRequestsLoading(true);
    setRequestsError(null);
    try {
      const response = await authFetch('/api/requests');
      if (!response.ok) {
        if (response.status === 401) {
          setSession(null);
        }
        throw new Error('Unable to load guest service requests.');
      }
      const payload = (await response.json()) as { requests: GuestRequestItem[] };
      setRequests(payload.requests);
    } catch (error) {
      setRequestsError(
        isServerUnavailable(error)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : error instanceof Error
            ? error.message
            : 'Unable to load guest service requests.',
      );
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .currentStaff()
      .then((result) => {
        if (!active) return;
        setSession(result);
        if (!result.mustChangePassword) {
          void fetchRooms();
          void fetchRouterHealth();
          void fetchCalls();
          void fetchRequests();
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          setSession(null);
          return;
        }
        setSessionError(
          isServerUnavailable(error)
            ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
            : error instanceof Error
              ? error.message
              : 'Dashboard unavailable.',
        );
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, [fetchRooms, fetchRouterHealth, fetchCalls, fetchRequests]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => void fetchRouterHealth(), 15_000);
    return () => window.clearInterval(timer);
  }, [session, fetchRouterHealth]);

  useEffect(() => {
    if (!session || session.mustChangePassword) {
      return;
    }

    const connection: Socket = io('/staff', {
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket'],
    });
    queueMicrotask(() => setSocket(connection));

    connection.on(SOCKET_EVENTS.CALL_INCOMING, (payload: CallIncomingPayload) => {
      setIncomingCall({
        callId: payload.callId,
        bookingId: payload.bookingId,
        roomNumber: payload.roomNumber,
        guestName: payload.guestName,
        startedAt: payload.startedAt,
        timeoutSeconds: payload.ringSeconds ?? 30,
      });
    });

    const clearCall = (callId: string) => {
      setIncomingCall((current) => (current?.callId === callId ? null : current));
    };

    connection.on(SOCKET_EVENTS.CALL_TAKEN, (payload: { callId: string }) =>
      clearCall(payload.callId),
    );
    connection.on(SOCKET_EVENTS.CALL_GONE, (payload: { callId: string }) =>
      clearCall(payload.callId),
    );
    connection.on(SOCKET_EVENTS.CALL_DECLINED, (payload: { callId: string }) =>
      clearCall(payload.callId),
    );
    connection.on(SOCKET_EVENTS.CALL_BUSY, (payload: { callId?: string }) => {
      if (payload.callId) clearCall(payload.callId);
    });

    connection.on(SOCKET_EVENTS.CALL_ACCEPTED, (payload: CallAcceptedPayload) => {
      const pending = incomingCallRef.current;
      if (!pending || pending.callId !== payload.callId) return;
      setActiveCall({
        callId: payload.callId,
        roomNumber: pending.roomNumber,
        guestName: pending.guestName,
        turn: {
          urls: payload.turnUrls,
          username: payload.turnUsername,
          credential: payload.turnPassword,
          ttlSeconds: payload.ttl,
        },
      });
      setIncomingCall(null);
    });

    connection.on(SOCKET_EVENTS.CALL_ENDED, (payload: { callId: string }) => {
      setActiveCall((current) => (current?.callId === payload.callId ? null : current));
      clearCall(payload.callId);
      void fetchCalls();
    });

    connection.on(
      SOCKET_EVENTS.ROUTER_STATUS,
      (payload: { ok: boolean; latencyMs: number | null; at: string }) => {
        setRouterState({
          id: 'router-live',
          isOnline: payload.ok,
          routerHost: 'lodge.lan',
          ssid: '',
          guestPortalBaseUrl: '',
          lastReconcileAt: payload.at,
          activeHotspotUsers: 0,
          notes: payload.ok ? `Latency ${payload.latencyMs ?? 0} ms` : 'Router offline',
        });
      },
    );

    const applyRequest = (payload: GuestRequestEventPayload) => {
      setRequests((current) => upsertRequest(current, mapEventRequest(payload)));
    };
    connection.on(SOCKET_EVENTS.REQUEST_NEW, applyRequest);
    connection.on(SOCKET_EVENTS.REQUEST_UPDATED, applyRequest);
    connection.on(SOCKET_EVENTS.BOOKING_UPDATED, () => void fetchRooms());
    connection.on(SOCKET_EVENTS.JOB_UPDATED, () => void fetchRooms());

    return () => {
      connection.disconnect();
      setSocket(null);
    };
  }, [session, fetchCalls, fetchRooms, fetchRequests]);

  async function handleLogout() {
    await api.logout().catch(() => undefined);
    setSession(null);
    setRooms([]);
    setRequests([]);
    setIncomingCall(null);
    setActiveCall(null);
  }

  if (!authReady) {
    return (
      <main className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-[var(--muted)]">
          <BrandMark className="w-6 h-6" />
          <span>Opening LodgeLink Reception...</span>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <LoginView
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((current) => !current)}
        onAuthenticated={(next) => setSession(next)}
        sessionMessage={sessionError}
      />
    );
  }

  if (session.mustChangePassword) {
    return (
      <PasswordChangeView
        onChangePassword={async (currentPassword, newPassword) => {
          await api.changePassword({ currentPassword, newPassword });
          setSession((current) => (current ? { ...current, mustChangePassword: false } : current));
          await fetchRooms();
        }}
      />
    );
  }

  const user = mapStaff(session);
  const openRequestsCount = requests.filter((request) => request.status !== 'COMPLETED').length;
  const missedCallsCount = calls.filter(
    (call) => call.outcome === 'MISSED' || call.outcome === 'BUSY',
  ).length;

  const navItems: Array<{ id: NavTab; label: string; badge?: number }> = [
    { id: 'rooms', label: 'Rooms' },
    { id: 'requests', label: 'Requests', badge: openRequestsCount },
    { id: 'calls', label: 'Calls', badge: missedCallsCount },
    { id: 'callbacks', label: 'Callbacks' },
    { id: 'history', label: 'History' },
    ...(user.role === 'manager' || user.role === 'admin'
      ? [
          { id: 'reports' as const, label: 'Reports' },
          { id: 'jobs' as const, label: 'Jobs' },
        ]
      : []),
    ...(user.role === 'admin' ? [{ id: 'admin' as const, label: 'Admin' }] : []),
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col lg:flex-row">
      <aside className="w-full lg:w-[248px] shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--border)] bg-[var(--surface)] flex flex-col justify-between">
        <div className="p-4 lg:p-5 space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] flex items-center justify-center">
              <BrandMark className="w-5 h-5" />
            </div>
            <div>
              <span className="font-semibold text-base block">{APP_NAME}</span>
              <span className="text-[11px] text-[var(--muted)] block">Magvig · Kumta</span>
            </div>
          </div>
          <nav aria-label="Primary navigation" className="flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] px-3.5 rounded-lg text-sm font-semibold flex items-center justify-between gap-2 whitespace-nowrap ${
                  activeTab === item.id
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-variant)]'
                }`}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="text-xs px-2 py-0.5 rounded">{item.badge}</span>
                )}
              </button>
            ))}
          </nav>
        </div>
        <div className="hidden lg:block p-5 border-t border-[var(--border)] text-xs text-[var(--muted)]">
          <p className="font-semibold text-[var(--ink)]">{user.username}</p>
          <p className="capitalize">{user.role}</p>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        <header className="border-b border-[var(--border)] bg-[var(--surface)] px-4 md:px-8 py-3 flex items-center justify-between">
          <span
            className={`text-xs font-semibold ${
              routerState?.isOnline
                ? 'text-[var(--success)]'
                : routerState
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--muted)]'
            }`}
          >
            Router: {routerState ? (routerState.isOnline ? 'Online' : 'Offline') : 'Checking'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((current) => !current)}
              className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold"
            >
              {darkMode ? 'Day Desk' : 'Night Shift'}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold"
            >
              Sign out
            </button>
          </div>
        </header>
        <div className="p-4 md:p-8">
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
              loading={false}
              error={null}
              onRetry={() => undefined}
            />
          )}
          {activeTab === 'callbacks' && <CallbacksView />}
          {activeTab === 'history' && (
            <HistoryView
              user={user}
              routerState={routerState}
              pendingRevocations={[]}
              onRefreshRouter={() => void fetchRouterHealth()}
              onSelectBooking={(bookingId) => setSelectedBookingId(bookingId)}
            />
          )}
          {activeTab === 'reports' && (user.role === 'manager' || user.role === 'admin') && (
            <ReportsView />
          )}
          {activeTab === 'jobs' && (user.role === 'manager' || user.role === 'admin') && (
            <JobsView />
          )}
          {activeTab === 'admin' && user.role === 'admin' && (
            <AdminView
              currentUser={user}
              rooms={rooms}
              onRoomsChanged={() => void fetchRooms()}
              onUserUpdated={() => undefined}
            />
          )}
        </div>
      </main>

      {checkInRoomId !== undefined && (
        <CheckInModal
          rooms={rooms}
          preselectedRoomId={checkInRoomId}
          onClose={() => setCheckInRoomId(undefined)}
          onCheckedIn={() => void fetchRooms()}
        />
      )}
      {selectedBookingId && (
        <BookingDetailDrawer
          bookingId={selectedBookingId}
          onClose={() => setSelectedBookingId(null)}
          onChanged={() => void fetchRooms()}
        />
      )}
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
