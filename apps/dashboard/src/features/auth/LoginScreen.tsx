import { useState, type FormEvent } from 'react';
import { BrandHeader } from '../../components/DesignSystem';
import { FormattedErrorText, OfflineBanner } from '../../components/StatePanels';
import { ThemeToggle } from '../../components/ThemeToggle';
import { useAppContext } from '../../contexts/AppContext';
import { useAuth } from './AuthContext';

export function LoginScreen() {
  const { login, authError, loading, clearAuthError } = useAuth();
  const { online } = useAppContext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setValidationError(null);
    clearAuthError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setValidationError('Enter your staff email address.');
      return;
    }
    if (!password) {
      setValidationError('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(trimmedEmail, password);
    } catch {
      // authError is already set by AuthContext
    } finally {
      setSubmitting(false);
    }
  };

  const errorMessage = validationError ?? authError;

  return (
    <div className="flex min-h-screen flex-col bg-background text-ink">
      {!online ? (
        <div className="mx-auto w-full max-w-md px-5 pt-6">
          <OfflineBanner />
        </div>
      ) : null}

      <main className="flex flex-1 items-center justify-center px-5 py-12 md:px-8">
        <div className="ll-card w-full max-w-md p-6 sm:p-8">
          <div className="mb-6">
            <div className="flex items-center justify-between gap-3">
              <BrandHeader title="LodgeLink" subtitle="Reception dashboard" />
              <ThemeToggle />
            </div>
            <p className="mt-5 text-[14px] leading-[20px] text-muted">
              Sign in with your reception or manager account.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="block text-[14px] leading-[20px] font-semibold text-ink"
              >
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setValidationError(null);
                }}
                disabled={submitting || loading}
                className="ll-input mt-1.5 block min-h-[50px] w-full px-4 py-2 disabled:bg-surface-variant"
                placeholder="staff@example.com"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[14px] leading-[20px] font-semibold text-ink"
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setValidationError(null);
                }}
                disabled={submitting || loading}
                className="ll-input mt-1.5 block min-h-[50px] w-full px-4 py-2 disabled:bg-surface-variant"
              />
            </div>

            {errorMessage ? (
              <div
                role="alert"
                className="break-words rounded-[12px] border border-danger-border bg-danger-container px-4 py-3 text-[14px] leading-[20px] text-danger [overflow-wrap:anywhere]"
              >
                <FormattedErrorText message={errorMessage} />
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting || loading || !online}
              className="ll-btn-primary mt-2 w-full"
            >
              {submitting || loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <p className="mt-6 border-t border-border pt-4 text-[13px] leading-[18px] text-muted">
            Staff accounts are managed in Firebase Authentication by the lodge manager.
          </p>
        </div>
      </main>
    </div>
  );
}
