import { useState, type FormEvent } from 'react';
import { ApiError, api, isServerUnavailable } from '../api.js';
import type { AuthMeResponse } from '@lodgelink/shared';
import type { StaffUser } from '../types.js';
import { BrandMark } from './BrandMark.js';

interface LoginViewProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onAuthenticated: (session: AuthMeResponse) => void;
  sessionMessage?: string | null;
}

function mapStaff(session: AuthMeResponse): StaffUser {
  return {
    id: session.staff.id,
    uid: session.staff.id,
    username: session.staff.username,
    displayName: session.staff.username,
    role: session.staff.role,
    totpEnabled: false,
    isActive: session.staff.active,
    isLocked: false,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: session.staff.createdAt ?? '',
  };
}

export function LoginView({
  darkMode,
  onToggleDark,
  onAuthenticated,
  sessionMessage,
}: LoginViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionMessage ?? null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const session = await api.login({
        username,
        password,
        ...(requiresTotp && totp ? { totp } : {}),
      });
      void mapStaff(session);
      onAuthenticated(session);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'TOTP_REQUIRED') {
        setRequiresTotp(true);
      }
      setError(
        isServerUnavailable(cause)
          ? 'Cannot reach the LodgeLink server. Check the local network and retry.'
          : cause instanceof Error
            ? cause.message
            : 'Sign-in failed.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col justify-between p-6">
      <div className="flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="text-sm text-[var(--muted)]">Magvig Lodge · Kumta</div>
        <button
          type="button"
          onClick={onToggleDark}
          className="min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-medium"
        >
          {darkMode ? 'Day Desk' : 'Night Shift'}
        </button>
      </div>
      <main className="w-full max-w-[420px] mx-auto my-8">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] flex items-center justify-center">
              <BrandMark className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-semibold">LodgeLink</h1>
              <p className="text-xs text-[var(--muted)]">Reception &amp; Admin Desk</p>
            </div>
          </div>
          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)] text-sm"
            >
              {error}
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--muted)] mb-1.5">
                Username
              </span>
              <input
                required
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-[var(--muted)] mb-1.5">
                Password
              </span>
              <input
                required
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              />
            </label>
            {requiresTotp && (
              <label className="block">
                <span className="block text-xs font-semibold text-[var(--muted)] mb-1.5">
                  6-digit TOTP code
                </span>
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  value={totp}
                  onChange={(event) => setTotp(event.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] font-mono"
                />
              </label>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] font-semibold"
            >
              {loading ? 'Signing in...' : 'Open reception desk'}
            </button>
          </form>
        </div>
      </main>
      <footer className="text-center text-xs text-[var(--muted)]">
        LodgeLink local operations
      </footer>
    </div>
  );
}
