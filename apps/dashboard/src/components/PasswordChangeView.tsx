import { useState, type FormEvent } from 'react';
import { isServerUnavailable } from '../api.js';

interface PasswordChangeViewProps {
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

export function PasswordChangeView({ onChangePassword }: PasswordChangeViewProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setOffline(false);
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await onChangePassword(currentPassword, newPassword);
    } catch (caught) {
      if (isServerUnavailable(caught)) {
        setOffline(true);
        setError('Cannot reach the LodgeLink server. Check the local network and retry.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Password update failed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="password-title">
        <p className="eyebrow">Account security</p>
        <h1 id="password-title">Change your password</h1>
        <p className="muted">
          A password change is required before you can open the staff dashboard.
        </p>
        <form className="form-stack" onSubmit={(event) => void submit(event)}>
          <label>
            Current password
            <input
              autoComplete="current-password"
              maxLength={1024}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
              type="password"
              value={currentPassword}
            />
          </label>
          <label>
            New password
            <input
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              onChange={(event) => setNewPassword(event.target.value)}
              required
              type="password"
              value={newPassword}
            />
          </label>
          <label>
            Confirm new password
            <input
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
              type="password"
              value={confirmPassword}
            />
          </label>
          {error && (
            <p className={offline ? 'form-error offline-message' : 'form-error'} role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary" disabled={submitting} type="submit">
            {submitting ? 'Updating password...' : 'Update password'}
          </button>
        </form>
      </section>
    </main>
  );
}
