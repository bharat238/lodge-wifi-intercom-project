import { Mic, MicOff, Phone, PhoneIncoming, PhoneOff, X } from 'lucide-react';
import { StatusBadge, TintedIconCircle } from '../../components/DesignSystem';
import { FormattedErrorText } from '../../components/StatePanels';
import { formatDurationSeconds } from '../../lib/dateFormat';
import { formatWaitingTitle } from './callWaiting';
import { useCalls } from './CallContext';

export function CallBars() {
  const {
    callState,
    showCallEnded,
    activeCall,
    incomingCall,
    waitingCalls,
    waitingNowMs,
    callError,
    muted,
    elapsedSeconds,
    clearCallError,
    answerIncomingCall,
    declineIncomingCall,
    declineWaitingCall,
    endActiveCall,
    toggleMute,
  } = useCalls();

  const hasIncoming = callState === 'incoming' && incomingCall !== null;
  const hasCalling = callState === 'calling' && activeCall !== null;
  const hasInCall = callState === 'in_call' && activeCall !== null;
  const hasEnded = callState === 'idle' && showCallEnded;
  const hasWaiting = waitingCalls.length > 0;
  const hasBottomPanel = hasIncoming || hasCalling || hasInCall || hasEnded || Boolean(callError);

  if (!hasWaiting && !hasBottomPanel) {
    return null;
  }

  return (
    <>
      {hasWaiting ? (
        <div
          aria-live="polite"
          aria-label="Waiting guest calls"
          className="pointer-events-none fixed inset-x-0 top-0 z-50 flex max-h-[45dvh] flex-col gap-2.5 overflow-y-auto p-3 sm:inset-x-auto sm:top-6 sm:right-6 sm:w-[360px] sm:p-0"
        >
          {waitingCalls.map((item) => {
            const waitSeconds = Math.max(0, Math.floor((waitingNowMs - item.queuedAtMs) / 1000));
            return (
              <div
                key={item.callId}
                role="status"
                className="pointer-events-auto rounded-[18px] border border-accent bg-surface p-4 text-ink"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-warning-border bg-warning-container text-warning">
                      <PhoneIncoming className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="break-words text-[14px] leading-[20px] font-semibold text-ink">
                        {formatWaitingTitle(item.roomNumber, item.guestName)}
                      </p>
                      <p className="mt-0.5 font-mono text-[13px] font-semibold text-accent tabular-nums">
                        Waiting {formatDurationSeconds(waitSeconds)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void declineWaitingCall(item.callId)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-danger px-4 text-[13px] font-semibold text-on-danger transition-opacity hover:opacity-90"
                  >
                    <PhoneOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Decline</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {hasBottomPanel ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col gap-3 p-3 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[392px] sm:p-0">
          {hasIncoming && incomingCall ? (
            <div
              role="alertdialog"
              aria-label="Incoming guest call"
              className="pointer-events-auto rounded-[18px] border border-accent bg-surface p-5 text-ink"
            >
              <div className="flex items-start gap-4">
                <TintedIconCircle tone={muted ? 'danger' : 'accent'}>
                  {muted ? (
                    <MicOff className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <Mic className="h-6 w-6" aria-hidden="true" />
                  )}
                </TintedIconCircle>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge tone="warning">Incoming</StatusBadge>
                    <span className="font-mono text-[14px] font-semibold text-accent tabular-nums">
                      {formatDurationSeconds(elapsedSeconds)}
                    </span>
                  </div>
                  <p className="ll-title truncate text-ink">{incomingCall.guestName}</p>
                  {incomingCall.roomNumber.trim() ? (
                    <p className="font-mono text-[16px] font-semibold text-ink tabular-nums">
                      Room {incomingCall.roomNumber.trim()}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => void declineIncomingCall()}
                  className="ll-btn-danger w-full px-4"
                >
                  <PhoneOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Decline</span>
                </button>
                <button
                  type="button"
                  onClick={() => void answerIncomingCall()}
                  className="ll-btn-primary w-full px-4"
                >
                  <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Answer</span>
                </button>
              </div>
            </div>
          ) : null}

          {hasCalling && activeCall ? (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto rounded-[18px] border border-accent bg-surface p-5 text-ink"
            >
              <div className="flex items-start gap-4">
                <TintedIconCircle tone={muted ? 'danger' : 'accent'}>
                  {muted ? (
                    <MicOff className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <Mic className="h-6 w-6" aria-hidden="true" />
                  )}
                </TintedIconCircle>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge tone="accent">Calling</StatusBadge>
                    <span className="font-mono text-[14px] font-semibold text-accent tabular-nums">
                      {formatDurationSeconds(elapsedSeconds)}
                    </span>
                  </div>
                  <p className="ll-title truncate text-ink">{activeCall.guestName}</p>
                  {activeCall.roomNumber.trim() ? (
                    <p className="font-mono text-[16px] font-semibold text-ink tabular-nums">
                      Room {activeCall.roomNumber.trim()}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="ll-btn-secondary w-full px-4"
                >
                  {muted ? (
                    <>
                      <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Unmute</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Mute</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void endActiveCall()}
                  className="ll-btn-danger w-full px-4"
                >
                  <PhoneOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>End</span>
                </button>
              </div>
            </div>
          ) : null}

          {hasInCall && activeCall ? (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto rounded-[18px] border border-accent bg-surface p-5 text-ink"
            >
              <div className="flex items-start gap-4">
                <TintedIconCircle tone={muted ? 'danger' : 'accent'}>
                  {muted ? (
                    <MicOff className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <Mic className="h-6 w-6" aria-hidden="true" />
                  )}
                </TintedIconCircle>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge tone="success">Connected</StatusBadge>
                    <span className="font-mono text-[14px] font-semibold text-accent tabular-nums">
                      {formatDurationSeconds(elapsedSeconds)}
                    </span>
                  </div>
                  <p className="ll-title truncate text-ink">{activeCall.guestName}</p>
                  {activeCall.roomNumber.trim() ? (
                    <p className="font-mono text-[16px] font-semibold text-ink tabular-nums">
                      Room {activeCall.roomNumber.trim()}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="ll-btn-secondary w-full px-4"
                >
                  {muted ? (
                    <>
                      <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Unmute</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Mute</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void endActiveCall()}
                  className="ll-btn-danger w-full px-4"
                >
                  <PhoneOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>End</span>
                </button>
              </div>
            </div>
          ) : null}

          {hasEnded ? (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-auto rounded-[18px] border border-border bg-surface px-5 py-4 text-ink"
            >
              <div className="flex items-center gap-3">
                <PhoneOff className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <span className="text-[14px] font-semibold text-ink">Call ended</span>
              </div>
            </div>
          ) : null}

          {callError ? (
            <div
              role="alert"
              className="pointer-events-auto rounded-[18px] border border-danger-border bg-danger-container p-4 text-[14px] leading-[20px] text-danger"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                  <FormattedErrorText message={callError} />
                </span>
                <button
                  type="button"
                  onClick={clearCallError}
                  aria-label="Dismiss call notice"
                  className="shrink-0 rounded-full p-1.5 text-danger transition-colors hover:bg-surface-variant"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
