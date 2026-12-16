import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Router } from 'lucide-react';
import { authFetch } from '../lib/staff-api.ts';
import { isServerUnavailable } from '../api.ts';
import type { JobItem } from '../types.ts';
import { formatIstDateTime } from '../utils/format.ts';

const STATUS_LABELS: Record<string, string> = {
  queued: 'Queued',
  running: 'Running',
  failed_retrying: 'Retrying',
  verifying: 'Verifying',
  done: 'Done',
};

function statusBadge(status: string): string {
  if (status === 'done') return 'bg-[var(--success-bg)] text-[var(--success)]';
  if (status === 'failed_retrying') return 'bg-[var(--danger-bg)] text-[var(--danger)]';
  if (status === 'running' || status === 'verifying') {
    return 'bg-[var(--warning-bg)] text-[var(--warning)]';
  }
  return 'bg-[var(--surface-variant)] text-[var(--muted)]';
}

export const JobsView: React.FC = () => {
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await authFetch('/api/jobs');
      const payload = (await response.json()) as { jobs?: JobItem[]; error?: { message?: string } };
      if (!response.ok) {
        throw new Error(payload.error?.message ?? 'Unable to load router jobs.');
      }
      setJobs(Array.isArray(payload.jobs) ? payload.jobs : []);
    } catch (err) {
      setError(
        isServerUnavailable(err)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : err instanceof Error
            ? err.message
            : 'Unable to load router jobs.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void load());
  }, [load]);

  async function handleRetry(job: JobItem) {
    setBusyId(job.id);
    setError(null);
    try {
      const response = await authFetch(`/api/health/router/retry/${job.bookingId}`, {
        method: 'POST',
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(payload?.error?.message ?? 'Unable to retry the job.');
      }
      await load();
    } catch (err) {
      setError(
        isServerUnavailable(err)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : err instanceof Error
            ? err.message
            : 'Unable to retry the job.',
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Router Jobs</h1>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Provisioning and revocation jobs against the lodge router
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)]"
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
      ) : jobs.length === 0 ? (
        <div className="p-10 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-center space-y-1.5">
          <Router className="w-5 h-5 mx-auto text-[var(--muted)]" />
          <p className="text-base font-semibold">No router jobs</p>
          <p className="text-sm text-[var(--muted)]">
            Provisioning and revocation jobs appear here while a stay changes state.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-variant)] text-xs font-semibold text-[var(--muted)]">
                <th className="py-3 px-4">Room</th>
                <th className="py-3 px-4">Guest</th>
                <th className="py-3 px-4">Kind</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Attempts</th>
                <th className="py-3 px-4">Next Attempt</th>
                <th className="py-3 px-4">Last Error</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-sm">
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td className="py-3 px-4 font-mono-tabular font-semibold">
                    Room {job.roomNumber}
                  </td>
                  <td className="py-3 px-4 font-medium">{job.guestName}</td>
                  <td className="py-3 px-4 capitalize">{job.kind}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold ${statusBadge(
                        job.status,
                      )}`}
                    >
                      {STATUS_LABELS[job.status] ?? job.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular tnum">{job.attempts}</td>
                  <td className="py-3 px-4 font-mono-tabular text-[var(--muted)]">
                    {formatIstDateTime(job.nextAttemptAt)}
                  </td>
                  <td className="py-3 px-4 text-[var(--muted)] max-w-[240px] truncate">
                    {job.lastError ?? '—'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => void handleRetry(job)}
                      disabled={busyId === job.id}
                      className="min-h-[40px] px-3 rounded-lg border border-[var(--border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--surface-variant)] disabled:opacity-40"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{busyId === job.id ? 'Retrying...' : 'Retry'}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
