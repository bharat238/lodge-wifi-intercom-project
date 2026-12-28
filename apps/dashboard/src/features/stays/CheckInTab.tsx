import { useMemo, useState, type FormEvent } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { FormattedErrorText } from '../../components/StatePanels';
import {
  Timestamp,
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { useAppContext } from '../../contexts/AppContext';
import { useAuth } from '../auth/AuthContext';
import { runtimeConfig } from '../../firebase/config';
import { stayConverter } from '../../firebase/converters';
import { getUserFacingErrorMessage } from '../../firebase/errors';
import { getFirebaseServices } from '../../firebase/init';
import { formatAccessCode, generateAccessCode } from '../../lib/accessCode';
import {
  addDays,
  formatDateTime,
  getTomorrowAtElevenLocal,
  parseLocalDateTimeInput,
  toLocalDateTimeInput,
} from '../../lib/dateFormat';
import { buildWelcomeMessage, buildWhatsAppUrl } from '../../lib/messages';
import { validatePhoneInput } from '../../lib/phone';

interface CreatedStayResult {
  code: string;
  guestName: string;
  guestPhone: string;
  roomNumber: string;
  checkInMs: number;
  checkOutMs: number;
}

const MAX_CODE_RETRIES = 5;

export function CheckInTab() {
  const { staff } = useAuth();
  const { hotelName, serverNowMs, online } = useAppContext();

  const [guestName, setGuestName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [checkInInput, setCheckInInput] = useState(() => toLocalDateTimeInput(Date.now()));
  const [checkOutInput, setCheckOutInput] = useState(() =>
    toLocalDateTimeInput(getTomorrowAtElevenLocal(Date.now())),
  );
  const [isDemoWindow, setIsDemoWindow] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<CreatedStayResult | null>(null);
  const [copiedField, setCopiedField] = useState<'code' | 'message' | null>(null);

  const phoneCheck = useMemo(() => validatePhoneInput(phoneInput), [phoneInput]);

  const welcomeMessage = useMemo(() => {
    if (!result) {
      return '';
    }
    return buildWelcomeMessage({
      hotelName,
      apkUrl: runtimeConfig.apkUrl,
      accessCode: result.code,
      checkInMs: result.checkInMs,
      checkOutMs: result.checkOutMs,
    });
  }, [result, hotelName]);

  const handleQuickDays = (days: number) => {
    const baseMs = parseLocalDateTimeInput(checkInInput) ?? serverNowMs;
    const nextOut = addDays(baseMs, days);
    setCheckOutInput(toLocalDateTimeInput(nextOut));
    setIsDemoWindow(false);
    setFormError(null);
  };

  const handleDemoThreeMinutes = () => {
    const now = serverNowMs;
    setCheckInInput(toLocalDateTimeInput(now));
    setCheckOutInput(toLocalDateTimeInput(now + 3 * 60 * 1000));
    setIsDemoWindow(true);
    setFormError(null);
  };

  const handleCopy = async (text: string, field: 'code' | 'message') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      globalThis.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setFormError('Could not copy automatically. Select the text and copy manually.');
    }
  };

  const resetForm = () => {
    const now = serverNowMs;
    setGuestName('');
    setPhoneInput('');
    setRoomNumber('');
    setCheckInInput(toLocalDateTimeInput(now));
    setCheckOutInput(toLocalDateTimeInput(getTomorrowAtElevenLocal(now)));
    setIsDemoWindow(false);
    setFormError(null);
    setResult(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const services = getFirebaseServices();
    if (!services || !staff) {
      setFormError('Not signed in.');
      return;
    }

    const trimmedName = guestName.trim();
    if (!trimmedName) {
      setFormError('Guest name is required.');
      return;
    }

    if (!phoneCheck.valid) {
      setFormError(phoneCheck.error ?? 'Enter a valid phone number.');
      return;
    }

    const parsedIn = parseLocalDateTimeInput(checkInInput);
    const parsedOut = parseLocalDateTimeInput(checkOutInput);

    if (parsedIn === null || parsedOut === null) {
      setFormError('Choose valid check-in and check-out dates and times.');
      return;
    }

    // For demo 3-minute check-in, use exact seconds relative to now so it is active immediately.
    const checkInMs = isDemoWindow ? serverNowMs : parsedIn;
    const checkOutMs = isDemoWindow ? serverNowMs + 3 * 60 * 1000 : parsedOut;

    if (checkOutMs <= checkInMs) {
      setFormError('Check-out time must be after check-in time.');
      return;
    }

    if (!online) {
      setFormError('You are offline. Reconnect before creating a check-in.');
      return;
    }

    setSubmitting(true);
    try {
      const trimmedRoom = roomNumber.trim();
      let createdCode: string | null = null;

      for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt++) {
        const candidateCode = generateAccessCode();
        const stayRef = doc(services.db, 'stays', candidateCode).withConverter(stayConverter);

        const wrote = await runTransaction(services.db, async (tx) => {
          const existing = await tx.get(stayRef);
          if (existing.exists()) {
            return false;
          }
          tx.set(stayRef, {
            code: candidateCode,
            guestName: trimmedName,
            guestPhone: phoneCheck.normalized,
            roomNumber: trimmedRoom,
            checkInAt: Timestamp.fromMillis(checkInMs),
            checkOutAt: Timestamp.fromMillis(checkOutMs),
            createdBy: staff.uid,
            createdAt: serverTimestamp() as unknown as Timestamp,
          });
          return true;
        });

        if (wrote) {
          createdCode = candidateCode;
          break;
        }
      }

      if (!createdCode) {
        setFormError('Could not generate a unique access code. Please try again.');
        return;
      }

      setResult({
        code: createdCode,
        guestName: trimmedName,
        guestPhone: phoneCheck.normalized,
        roomNumber: trimmedRoom,
        checkInMs,
        checkOutMs,
      });
    } catch (err) {
      setFormError(getUserFacingErrorMessage(err, 'Could not save this check-in.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    const formattedCode = formatAccessCode(result.code);
    const whatsappHref = buildWhatsAppUrl(result.guestPhone, welcomeMessage);

    return (
      <section className="space-y-6">
        <div>
          <p className="ll-eyebrow text-success">Check-in saved</p>
          <h1 className="ll-headline mt-1 text-ink">
            {result.guestName}
            {result.roomNumber ? ` — Room ${result.roomNumber}` : ''}
          </h1>
          <p className="mt-1 font-mono text-[13px] text-muted tabular-nums">
            {formatDateTime(result.checkInMs)} to {formatDateTime(result.checkOutMs)}
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
          <div className="ll-card flex flex-col justify-between">
            <div>
              <p className="ll-eyebrow text-accent">Access code</p>
              <p className="mt-4 font-mono text-[44px] leading-none font-semibold tracking-[0.12em] text-ink tabular-nums sm:text-[52px]">
                {formattedCode}
              </p>
              <p className="mt-4 text-[14px] leading-[20px] text-muted">
                Share this code with the guest so their app unlocks WiFi and intercom for the stay.
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <a href={whatsappHref} target="_blank" rel="noopener noreferrer" className="ll-btn-primary">
                <span>Send on WhatsApp</span>
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => void handleCopy(result.code, 'code')}
                className="ll-btn-secondary"
              >
                {copiedField === 'code' ? (
                  <>
                    <Check className="h-4 w-4 text-success" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy code</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="ll-card flex flex-col">
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="welcome-message" className="ll-title text-ink">
                Message for guest
              </label>
              <button
                type="button"
                onClick={() => void handleCopy(welcomeMessage, 'message')}
                className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-accent hover:opacity-80"
              >
                {copiedField === 'message' ? (
                  <>
                    <Check className="h-4 w-4 text-success" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy message</span>
                  </>
                )}
              </button>
            </div>

            <textarea
              id="welcome-message"
              readOnly
              rows={6}
              value={welcomeMessage}
              className="ll-input mt-4 block flex-1 resize-none bg-surface-variant px-4 py-3 text-[14px] leading-[22px]"
            />

            {formError ? (
              <p role="alert" className="mt-3 text-[14px] font-medium text-danger">
                {formError}
              </p>
            ) : null}

            <div className="mt-6 flex items-center justify-end">
              <button type="button" onClick={resetForm} className="ll-btn-secondary">
                New check-in
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div>
        <p className="ll-eyebrow text-accent">Reception</p>
        <h1 className="ll-headline mt-1 text-ink">Check-in</h1>
        <p className="mt-1 text-[14px] leading-[20px] text-muted">
          Create a stay window and generate a one-time access code for the guest app.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="ll-card" noValidate>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="ll-eyebrow text-accent">Guest details</h2>
            </div>

            <div>
              <label htmlFor="guest-name" className="block text-[14px] font-semibold text-ink">
                Guest name
              </label>
              <input
                id="guest-name"
                type="text"
                required
                maxLength={120}
                value={guestName}
                onChange={(e) => {
                  setGuestName(e.target.value);
                  setFormError(null);
                }}
                className="ll-input mt-2 block min-h-[48px] w-full px-4 py-2"
                placeholder="Full name"
              />
            </div>

            <div>
              <label htmlFor="guest-phone" className="block text-[14px] font-semibold text-ink">
                Phone number
              </label>
              <input
                id="guest-phone"
                type="tel"
                required
                value={phoneInput}
                onChange={(e) => {
                  setPhoneInput(e.target.value);
                  setFormError(null);
                }}
                className="ll-input mt-2 block min-h-[48px] w-full px-4 py-2 font-mono tabular-nums"
                placeholder="9876543210"
              />
              {phoneInput.trim() ? (
                <p
                  className={`mt-2 font-mono text-[13px] tabular-nums ${
                    phoneCheck.valid ? 'text-muted' : 'text-danger'
                  }`}
                >
                  {phoneCheck.valid ? `Stored as: ${phoneCheck.normalized}` : phoneCheck.error}
                </p>
              ) : (
                <p className="mt-2 text-[13px] text-muted">
                  10-digit numbers automatically get prefix 91.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="room-label" className="block text-[14px] font-semibold text-ink">
                Room label <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="room-label"
                type="text"
                maxLength={40}
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                className="ll-input mt-2 block min-h-[48px] w-full px-4 py-2 font-mono"
                placeholder="e.g. 102"
              />
            </div>
          </div>

          <div className="space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="ll-eyebrow text-accent">Stay window</h2>
            </div>

            <div>
              <label htmlFor="check-in-at" className="block text-[14px] font-semibold text-ink">
                Check-in date and time
              </label>
              <input
                id="check-in-at"
                type="datetime-local"
                required
                value={checkInInput}
                onChange={(e) => {
                  setCheckInInput(e.target.value);
                  setIsDemoWindow(false);
                  setFormError(null);
                }}
                className="ll-input mt-2 block min-h-[48px] w-full px-4 py-2 tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="check-out-at" className="block text-[14px] font-semibold text-ink">
                Check-out date and time
              </label>
              <input
                id="check-out-at"
                type="datetime-local"
                required
                value={checkOutInput}
                onChange={(e) => {
                  setCheckOutInput(e.target.value);
                  setIsDemoWindow(false);
                  setFormError(null);
                }}
                className="ll-input mt-2 block min-h-[48px] w-full px-4 py-2 tabular-nums"
              />
            </div>

            <div className="space-y-2 pt-1">
              <span className="block text-[13px] font-semibold text-muted">Quick duration</span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickDays(1)}
                  className="inline-flex min-h-[42px] items-center rounded-full border border-border bg-primary-container px-4 text-[14px] font-semibold text-ink transition-colors hover:border-accent"
                >
                  +1 day
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDays(2)}
                  className="inline-flex min-h-[42px] items-center rounded-full border border-border bg-primary-container px-4 text-[14px] font-semibold text-ink transition-colors hover:border-accent"
                >
                  +2 days
                </button>
                <button
                  type="button"
                  onClick={handleDemoThreeMinutes}
                  className={`inline-flex min-h-[42px] items-center rounded-full border px-4 text-[14px] font-semibold transition-colors ${
                    isDemoWindow
                      ? 'border-warning-border bg-warning-container text-warning'
                      : 'border-border bg-primary-container text-ink hover:border-accent'
                  }`}
                >
                  Demo: 3 minutes
                </button>
              </div>
              {isDemoWindow ? (
                <p className="text-[13px] font-medium text-warning">
                  Demo mode selected: check-in starts right now and ends in 3 minutes when submitted.
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {formError ? (
          <div
            role="alert"
            className="mt-6 break-words rounded-[18px] border border-danger-border bg-danger-container p-4 text-[14px] leading-[20px] text-danger [overflow-wrap:anywhere]"
          >
            <FormattedErrorText message={formError} />
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-end border-t border-border pt-5">
          <button
            type="submit"
            disabled={submitting || !online}
            className="ll-btn-primary"
          >
            {submitting ? 'Saving check-in...' : 'Create access code'}
          </button>
        </div>
      </form>
    </section>
  );
}
