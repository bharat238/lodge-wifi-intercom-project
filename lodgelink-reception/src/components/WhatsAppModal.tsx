import React, { useState } from 'react';
import { ExternalLink, MessageSquare, Sparkles, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { BookingSummary } from '../types.ts';
import { buildGuestWhatsAppText, buildWhatsAppLink } from '../utils/format.ts';

interface WhatsAppModalProps {
  booking: BookingSummary;
  onClose: () => void;
}

export const WhatsAppModal: React.FC<WhatsAppModalProps> = ({ booking, onClose }) => {
  const defaultMessage = buildGuestWhatsAppText({
    guestName: booking.guestName,
    roomNumber: booking.roomNumber ?? String(booking.roomId),
    wifiSsid: booking.wifiSsid,
    wifiToken: booking.wifiToken,
    guestPortalUrl:
      booking.guestPortalUrl ?? `https://get.magvig.lodgelink.in/s#${booking.activationCode}`,
    activationCode: booking.activationCode,
    checkOutAt: booking.checkOutAt,
  });

  const [message, setMessage] = useState(defaultMessage);
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  const waHref = buildWhatsAppLink(booking.guestPhone, message);

  async function handleQuickNote() {
    setDrafting(true);
    setDraftError(null);
    try {
      const res = await authFetch('/api/assistant/draft', {
        method: 'POST',
        body: JSON.stringify({
          guestName: booking.guestName,
          roomNumber: booking.roomNumber ?? String(booking.roomId),
          context: `Write a brief 2-line warm welcome note to prepend to their Wi-Fi check-in message (Wi-Fi SSID ${booking.wifiSsid}).`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Online assistant unavailable on LAN.');
      }
      if (data.draft) {
        setMessage(`${data.draft}\n\n${defaultMessage}`);
      }
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Unable to generate greeting.');
    } finally {
      setDrafting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="wa-modal-title" className="text-lg font-semibold">
              Confirm WhatsApp Dispatch
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Verify guest phone number before opening WhatsApp
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-lg border border-[var(--border)] flex items-center justify-center hover:bg-[var(--surface-variant)]"
            aria-label="Close WhatsApp confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 rounded-lg border border-[var(--border)] bg-[var(--surface-variant)] flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--muted)]">Recipient</p>
            <p className="text-sm font-semibold">
              {booking.guestName} · Room {booking.roomNumber ?? booking.roomId}
            </p>
          </div>
          <span className="font-mono-tabular text-sm font-semibold text-[var(--ink)]">
            {booking.guestPhone}
          </span>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="wa-message-box" className="text-xs font-semibold text-[var(--muted)]">
              Message Preview
            </label>
            <button
              type="button"
              disabled={drafting}
              onClick={handleQuickNote}
              className="text-xs font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{drafting ? 'Drafting...' : 'Add Quick Greeting'}</span>
            </button>
          </div>
          <textarea
            id="wa-message-box"
            rows={9}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono-tabular leading-relaxed text-[var(--ink)]"
          />
          {draftError && (
            <p className="mt-1.5 text-xs text-[var(--warning)]">{draftError}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--surface-variant)]"
          >
            Cancel
          </button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-lg bg-[var(--primary)] text-[var(--on-primary)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Open WhatsApp</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};
