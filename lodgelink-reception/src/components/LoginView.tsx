import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, Sun, Moon, ArrowRight, KeyRound } from 'lucide-react';
import { signInWithGoogle, setStaffSessionToken } from '../lib/firebase.ts';
import type { StaffUser } from '../types.ts';
import { BrandMark } from './BrandMark.tsx';

interface LoginViewProps {
  darkMode: boolean;
  onToggleDark: () => void;
  onAuthenticated: (user: StaffUser) => void;
  sessionMessage?: string | null;
}

export const LoginView: React.FC<LoginViewProps> = ({
  darkMode,
  onToggleDark,
  onAuthenticated,
  sessionMessage,
}) => {
  const [mode, setMode] = useState<'google' | 'lan' | 'claim'>('google');
  const [hasLocalAdmin, setHasLocalAdmin] = useState<boolean>(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requiresTotp, setRequiresTotp] = useState(false);

  // Claim local admin fields
  const [claimDisplayName, setClaimDisplayName] = useState('');
  const [claimEmail, setClaimEmail] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(sessionMessage ?? null);

  useEffect(() => {
    if (sessionMessage) setError(sessionMessage);
  }, [sessionMessage]);

  useEffect(() => {
    fetch('/api/auth/local-status')
      .then((r) => r.json())
      .then((data) => {
        if (typeof data?.hasLocalAdmin === 'boolean') {
          setHasLocalAdmin(data.hasLocalAdmin);
        }
      })
      .catch(() => undefined);
  }, []);

  async function handleGoogleLogin() {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      setStaffSessionToken(null);
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${idToken}` },
        credentials: 'include',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not verify staff account.');
      }
      onAuthenticated(data.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleLanLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          username,
          password,
          totpCode: requiresTotp && totpCode ? totpCode : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresTotp) {
          setRequiresTotp(true);
        }
        throw new Error(data.error || 'Sign-in failed.');
      }
      setStaffSessionToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimLocalAdmin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/claim-local-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          username,
          displayName: claimDisplayName,
          email: claimEmail,
          password,
          role: 'admin',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Setup failed.');
      }
      setStaffSessionToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save admin credentials.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col justify-between p-6">
      <div className="flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="flex items-center gap-2.5 text-sm text-[var(--muted)]">
          <span>Magvig Lodge</span>
          <span aria-hidden="true">·</span>
          <span>Kumta</span>
        </div>
        <button
          type="button"
          onClick={onToggleDark}
          className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-medium hover:bg-[var(--surface-variant)] transition-colors whitespace-nowrap shrink-0"
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>{darkMode ? 'Day Desk' : 'Night Shift'}</span>
        </button>
      </div>

      <main className="w-full max-w-[420px] mx-auto my-8">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] flex items-center justify-center">
              <BrandMark className="w-6 h-6 text-[var(--ink)]" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-[var(--ink)]">
                LodgeLink
              </h1>
              <p className="text-xs text-[var(--muted)]">
                Reception &amp; Admin Desk
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg border border-[var(--danger)] bg-[var(--danger-bg)] text-[var(--danger)] text-sm leading-snug"
            >
              {error}
            </div>
          )}

          <div className="flex items-center gap-1 p-1 bg-[var(--surface-variant)] rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('google');
                setError(null);
              }}
              className={`flex-1 min-h-[40px] px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'google'
                  ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Google Account
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('lan');
                setError(null);
              }}
              className={`flex-1 min-h-[40px] px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'lan'
                  ? 'bg-[var(--surface)] text-[var(--ink)] border border-[var(--border)]'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              LAN Staff Login
            </button>
          </div>

          {mode === 'google' && (
            <div className="space-y-4">
              <p className="text-sm text-[var(--muted)] leading-relaxed">
                Sign in with your authorized LodgeLink Google account to open the
                reception desk and verify MikroTik Wi-Fi sessions.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full min-h-[48px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] font-semibold text-sm flex items-center justify-center gap-2.5 hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                <span>{loading ? 'Signing in...' : 'Sign in with Google'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {mode === 'lan' && (
            <form onSubmit={handleLanLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1.5">
                  Staff Username
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="reception_desk"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm text-[var(--ink)]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter staff password"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm text-[var(--ink)]"
                />
              </div>

              {requiresTotp && (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] mb-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Admin 6-Digit Authenticator Code</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--accent)] bg-[var(--bg)] text-sm font-mono-tabular tracking-widest text-[var(--ink)]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Verifying...' : 'Sign in to Desk'}</span>
              </button>

              {!hasLocalAdmin && (
                <div className="pt-3 border-t border-[var(--border)] text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('claim');
                      setError(null);
                    }}
                    className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>First-time LAN setup: Claim local admin credentials</span>
                  </button>
                </div>
              )}
            </form>
          )}

          {mode === 'claim' && (
            <form onSubmit={handleClaimLocalAdmin} className="space-y-3.5">
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Create the initial offline LAN administrator account. This one-time
                setup locks automatically once claimed.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={claimDisplayName}
                  onChange={(e) => setClaimDisplayName(e.target.value)}
                  placeholder="Magvig Manager"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Email
                </label>
                <input
                  type="email"
                  required
                  value={claimEmail}
                  onChange={(e) => setClaimEmail(e.target.value)}
                  placeholder="desk@magvig.in"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                  Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Choose strong password"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-sm"
                />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMode('lan')}
                  className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-variant)]"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 min-h-[44px] px-4 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] font-semibold text-sm hover:opacity-90 disabled:opacity-50"
                >
                  {loading ? 'Creating...' : 'Create Admin Account'}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[var(--muted)]">
        LodgeLink Local Reception Console · Zero-Internet LAN Ready
      </footer>
    </div>
  );
};
