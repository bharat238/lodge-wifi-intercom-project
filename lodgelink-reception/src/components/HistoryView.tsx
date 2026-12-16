import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Router,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AuditLogItem,
  NetworkSessionItem,
  PendingRevocationAlert,
  RouterStateItem,
  StaffUser,
} from '../types.ts';
import { formatBytes, formatIstDateTime } from '../utils/format.ts';

interface HistoryViewProps {
  user: StaffUser;
  routerState: RouterStateItem | null;
  pendingRevocations: PendingRevocationAlert[];
  onRefreshRouter: () => void;
  onSelectBooking: (bookingId: number) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  user,
  routerState,
  pendingRevocations,
  onRefreshRouter,
  onSelectBooking,
}) => {
  const [tab, setTab] = useState<'sessions' | 'router' | 'audit'>('sessions');
  const [sessions, setSessions] = useState<NetworkSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditLoading, setAuditLoading] = useState(false);

  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [togglingRouter, setTogglingRouter] = useState(false);

  const [analysisQuestion, setAnalysisQuestion] = useState('');
  const [analysisResult, setAnalysisResult] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError(null);
    try {
      const res = await authFetch('/api/sessions?limit=50');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load sessions.');
      setSessions(data.sessions ?? []);
    } catch (err) {
      setSessionsError(err instanceof Error ? err.message : 'Unable to load sessions.');
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  const loadAudit = useCallback(async (page: number) => {
    if (user.role !== 'admin') return;
    setAuditLoading(true);
    try {
      const res = await authFetch(`/api/audit?page=${page}`);
      const data = await res.json();
      if (res.ok) {
        setAuditLogs(data.logs ?? []);
        setAuditTotal(data.total ?? 0);
      }
    } finally {
      setAuditLoading(false);
    }
  }, [user.role]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (tab === 'audit' && user.role === 'admin') {
      void loadAudit(auditPage);
    }
  }, [tab, auditPage, loadAudit, user.role]);

  async function handleRetryRevocation(bookingId: number) {
    setRetryingId(bookingId);
    try {
      await authFetch(`/api/health/router/retry/${bookingId}`, { method: 'POST' });
      onRefreshRouter();
    } finally {
      setRetryingId(null);
    }
  }

  async function handleToggleRouter() {
    if (!routerState || user.role !== 'admin') return;
    setTogglingRouter(true);
    try {
      await authFetch('/api/health/router/toggle', {
        method: 'POST',
        body: JSON.stringify({ isOnline: !routerState.isOnline }),
      });
      onRefreshRouter();
    } finally {
      setTogglingRouter(false);
    }
  }

  async function handleAnalyzeOperations(e: React.FormEvent) {
    e.preventDefault();
    if (!analysisQuestion.trim()) return;
    setAnalyzing(true);
    setAnalysisError(null);
    setAnalysisResult(null);
    try {
      const res = await authFetch('/api/assistant/analyze', {
        method: 'POST',
        body: JSON.stringify({ question: analysisQuestion }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis unavailable offline.');
      setAnalysisResult(data.analysis);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  }

  const totalAuditPages = Math.max(1, Math.ceil(auditTotal / 25));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          History, Audit &amp; Router Health
        </h1>
        <p className="text-sm text-[var(--muted)] mt-0.5">
          Hotspot traffic logs, MikroTik LAN gateway state, and staff audit trail
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-variant)] w-fit">
        <button
          type="button"
          onClick={() => setTab('sessions')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition-colors ${
            tab === 'sessions'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Network Sessions
        </button>
        <button
          type="button"
          onClick={() => setTab('router')}
          className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition-colors ${
            tab === 'router'
              ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Router Health
          {pendingRevocations.length > 0 ? ` (${pendingRevocations.length})` : ''}
        </button>
        {user.role === 'admin' && (
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition-colors ${
              tab === 'audit'
                ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Audit Log
          </button>
        )}
      </div>

      {tab === 'sessions' && (
        <>
          {sessionsLoading ? (
            <div className="h-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
          ) : sessionsError ? (
            <div className="p-6 rounded-xl border border-[var(--danger)] bg-[var(--danger-bg)] flex items-center justify-between">
              <span className="text-sm text-[var(--danger)]">{sessionsError}</span>
              <button
                type="button"
                onClick={loadSessions}
                className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold"
              >
                Retry
              </button>
            </div>
          ) : sessions.length === 0 ? (
            <div className="p-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-center text-sm text-[var(--muted)]">
              No hotspot sessions recorded yet.
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                    <th className="py-3 px-4">Room / Guest</th>
                    <th className="py-3 px-4">Device</th>
                    <th className="py-3 px-4">MAC / IP</th>
                    <th className="py-3 px-4">Connected</th>
                    <th className="py-3 px-4 text-right">Data Used</th>
                    <th className="py-3 px-4">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-sm">
                  {sessions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 px-4">
                        <span className="font-mono-tabular font-semibold">
                          Room {s.roomNumber}
                        </span>
                        <span className="text-xs text-[var(--muted)] block">{s.guestName}</span>
                      </td>
                      <td className="py-3 px-4 font-medium">{s.deviceLabel}</td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-[var(--muted)]">
                        <div>{s.macAddress}</div>
                        <div>{s.ipAddress}</div>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-[var(--muted)]">
                        <div>In: {formatIstDateTime(s.startedAt)}</div>
                        {s.endedAt && <div>Out: {formatIstDateTime(s.endedAt)}</div>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular tnum">
                        {formatBytes(s.bytesIn + s.bytesOut)}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold ${
                            s.isActive
                              ? 'bg-[var(--success-bg)] text-[var(--success)]'
                              : 'bg-[var(--surface-variant)] text-[var(--muted)]'
                          }`}
                        >
                          {s.isActive ? 'Active' : 'Closed'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'router' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div
                className={`w-12 h-12 rounded-lg flex items-center justify-center ${
                  routerState?.isOnline
                    ? 'bg-[var(--success-bg)] text-[var(--success)]'
                    : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                }`}
              >
                {routerState?.isOnline ? (
                  <Wifi className="w-6 h-6" />
                ) : (
                  <WifiOff className="w-6 h-6" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-semibold">
                    MikroTik Gateway ({routerState?.routerHost ?? '192.168.88.1'})
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded text-xs font-semibold ${
                      routerState?.isOnline
                        ? 'bg-[var(--success-bg)] text-[var(--success)]'
                        : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                    }`}
                  >
                    {routerState?.isOnline ? 'Online' : 'Offline'}
                  </span>
                </div>
                <p className="text-xs text-[var(--muted)] mt-1 font-mono-tabular">
                  SSID: {routerState?.ssid} · Active Hotspot Bookings:{' '}
                  {routerState?.activeHotspotUsers ?? 0} · Last Reconcile:{' '}
                  {formatIstDateTime(routerState?.lastReconcileAt)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onRefreshRouter}
                className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh Status</span>
              </button>

              {user.role === 'admin' && (
                <button
                  type="button"
                  disabled={togglingRouter}
                  onClick={handleToggleRouter}
                  className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
                >
                  <Router className="w-3.5 h-3.5" />
                  <span>
                    {routerState?.isOnline ? 'Simulate Router Offline' : 'Restore Router Online'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Pending Revocations */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">
              Pending Revocations ({pendingRevocations.length})
            </h3>
            {pendingRevocations.length === 0 ? (
              <div className="p-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--muted)]">
                All checked-out rooms are verified clean on the MikroTik router.
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--danger)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                {pendingRevocations.map((item) => (
                  <div
                    key={item.bookingId}
                    className="p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-[var(--danger)] mt-0.5 shrink-0" />
                      <div>
                        <p className="text-sm font-semibold">
                          Room {item.roomNumber} · {item.guestName}
                        </p>
                        <p className="text-xs text-[var(--danger)] mt-0.5">
                          {item.errorMessage || 'Router revocation pending verification'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectBooking(item.bookingId)}
                        className="min-h-[40px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold hover:bg-[var(--surface-variant)]"
                      >
                        View Steps
                      </button>
                      <button
                        type="button"
                        disabled={retryingId === item.bookingId}
                        onClick={() => handleRetryRevocation(item.bookingId)}
                        className="min-h-[40px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>
                          {retryingId === item.bookingId ? 'Retrying...' : 'Retry Revocation'}
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Optional Shift & Router Diagnostics Helper (Only runs when online & triggered) */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <BrainCircuit className="w-5 h-5 text-[var(--accent)]" />
              <div>
                <h3 className="text-sm font-semibold">Shift &amp; Router Diagnostic Brief</h3>
                <p className="text-xs text-[var(--muted)]">
                  Optional deep analysis of active checkouts, pending requests, and router
                  alerts (requires internet access)
                </p>
              </div>
            </div>

            <form onSubmit={handleAnalyzeOperations} className="flex flex-wrap gap-2.5">
              <input
                type="text"
                value={analysisQuestion}
                onChange={(e) => setAnalysisQuestion(e.target.value)}
                placeholder="e.g. Summarize rooms due for checkout today and any pending issues"
                className="flex-1 min-w-[260px] min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
              />
              <button
                type="submit"
                disabled={analyzing || !analysisQuestion.trim()}
                className="min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-xs font-semibold disabled:opacity-50"
              >
                {analyzing ? 'Analyzing...' : 'Run Shift Brief'}
              </button>
            </form>

            {analysisError && (
              <p className="text-xs text-[var(--warning)]">{analysisError}</p>
            )}
            {analysisResult && (
              <div className="p-4 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm whitespace-pre-wrap leading-relaxed">
                {analysisResult}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'audit' && user.role === 'admin' && (
        <div className="space-y-4">
          {auditLoading ? (
            <div className="h-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
          ) : (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                    <th className="py-3 px-4">Timestamp (IST)</th>
                    <th className="py-3 px-4">Staff</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-sm">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-3 px-4 font-mono-tabular text-xs text-[var(--muted)] whitespace-nowrap">
                        {formatIstDateTime(log.createdAt)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-medium">{log.actorName}</span>
                        <span className="text-xs text-[var(--muted)] ml-1.5 capitalize">
                          ({log.actorRole})
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono-tabular text-xs font-semibold">
                        {log.action}
                      </td>
                      <td className="py-3 px-4 text-xs">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="font-mono-tabular">
              Page {auditPage} of {totalAuditPages} · {auditTotal} entries
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={auditPage <= 1}
                onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={auditPage >= totalAuditPages}
                onClick={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}
                className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] disabled:opacity-40 inline-flex items-center gap-1"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
