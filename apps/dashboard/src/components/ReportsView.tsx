import React, { useCallback, useEffect, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/staff-api.ts';
import { isServerUnavailable } from '../api.ts';
import type { CallsReportRow, OccupancyReportRow, RequestsReportRow } from '../types.ts';
import { formatIstDateTime } from '../utils/format.ts';

type ReportTab = 'occupancy' | 'calls' | 'requests';

const IST_TZ = 'Asia/Kolkata';

const REQUEST_TYPE_LABELS: Record<string, string> = {
  water_bottle: 'Water Bottle',
  fresh_towels: 'Fresh Towels',
  room_cleaning: 'Room Cleaning',
  late_checkout: 'Late Checkout',
};

function istDateString(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function toRangeIso(fromDate: string, toDate: string): { from: string; to: string } {
  const from = new Date(`${fromDate}T00:00:00+05:30`);
  const to = new Date(`${toDate}T00:00:00+05:30`);
  to.setDate(to.getDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

export const ReportsView: React.FC = () => {
  const today = new Date();
  const weekAgo = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
  const [fromDate, setFromDate] = useState(() => istDateString(weekAgo));
  const [toDate, setToDate] = useState(() => istDateString(today));
  const [tab, setTab] = useState<ReportTab>('occupancy');
  const [occupancy, setOccupancy] = useState<OccupancyReportRow[]>([]);
  const [calls, setCalls] = useState<CallsReportRow[]>([]);
  const [requests, setRequests] = useState<RequestsReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { from, to } = toRangeIso(fromDate, toDate);
      const query = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      const response = await authFetch(`/api/reports/${tab}${query}`);
      const payload = (await response.json()) as {
        rows?: unknown;
        error?: { message?: string };
      };
      if (!response.ok) {
        throw new Error(payload.error?.message ?? 'Unable to load the report.');
      }
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      if (tab === 'occupancy') {
        setOccupancy(rows as OccupancyReportRow[]);
      } else if (tab === 'calls') {
        setCalls(rows as CallsReportRow[]);
      } else {
        setRequests(rows as RequestsReportRow[]);
      }
    } catch (err) {
      setError(
        isServerUnavailable(err)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : err instanceof Error
            ? err.message
            : 'Unable to load the report.',
      );
    } finally {
      setLoading(false);
    }
  }, [tab, fromDate, toDate]);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const { from, to } = toRangeIso(fromDate, toDate);
      const query = `?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&maskPii=true`;
      const response = await authFetch(`/api/reports/export.csv${query}`);
      if (!response.ok) {
        throw new Error('Unable to export bookings.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'lodgelink-bookings.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(
        isServerUnavailable(err)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : err instanceof Error
            ? err.message
            : 'Unable to export bookings.',
      );
    } finally {
      setExporting(false);
    }
  }

  const rowsCount =
    tab === 'occupancy' ? occupancy.length : tab === 'calls' ? calls.length : requests.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Occupancy, call performance and guest request summaries
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting}
          className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)] disabled:opacity-40"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>{exporting ? 'Preparing...' : 'Export Bookings (CSV)'}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--surface-variant)] w-fit">
          {(['occupancy', 'calls', 'requests'] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold capitalize transition-colors ${
                tab === id
                  ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {id === 'calls' ? 'Calls' : id === 'requests' ? 'Requests' : 'Occupancy'}
            </button>
          ))}
        </div>
        <label className="text-xs text-[var(--muted)] flex items-center gap-2">
          From
          <input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="min-h-[40px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--ink)]"
          />
        </label>
        <label className="text-xs text-[var(--muted)] flex items-center gap-2">
          To
          <input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="min-h-[40px] px-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--ink)]"
          />
        </label>
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-[40px] px-3.5 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <div className="h-48 rounded-xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
      ) : error ? (
        <div className="p-6 rounded-xl border border-[var(--danger)] bg-[var(--danger-bg)] flex items-center justify-between">
          <span className="text-sm text-[var(--danger)]">{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      ) : rowsCount === 0 ? (
        <div className="p-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-center text-sm text-[var(--muted)]">
          No activity recorded in the selected range.
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
          {tab === 'occupancy' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Check-Ins</th>
                  <th className="py-3 px-4 text-right">Occupied Room-Nights</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm">
                {occupancy.map((row) => (
                  <tr key={row.date}>
                    <td className="py-3 px-4 font-mono-tabular">{row.date}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">{row.stays}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">
                      {row.occupiedRoomNights}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'calls' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Calls</th>
                  <th className="py-3 px-4 text-right">Missed</th>
                  <th className="py-3 px-4 text-right">Avg Answer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm">
                {calls.map((row) => (
                  <tr key={row.date}>
                    <td className="py-3 px-4 font-mono-tabular">{row.date}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">{row.total}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">{row.missed}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">
                      {row.avgAnswerSeconds === null
                        ? '—'
                        : `${Math.round(row.avgAnswerSeconds)}s`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'requests' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                  <th className="py-3 px-4">Request Type</th>
                  <th className="py-3 px-4 text-right">Requests</th>
                  <th className="py-3 px-4 text-right">Avg Completion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm">
                {requests.map((row) => (
                  <tr key={row.requestType}>
                    <td className="py-3 px-4 font-medium">
                      {REQUEST_TYPE_LABELS[row.requestType] ?? row.requestType}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">{row.total}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular tnum">
                      {row.avgCompletionMinutes === null
                        ? '—'
                        : `${Math.round(row.avgCompletionMinutes)} min`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <p className="text-xs text-[var(--muted)]">
        Range shown in IST · generated {formatIstDateTime(new Date().toISOString())}
      </p>
    </div>
  );
};
