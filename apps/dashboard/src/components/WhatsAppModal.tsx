import React, { useState } from 'react';
import { ExternalLink, MessageSquare, X } from 'lucide-react';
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

  const waHref = buildWhatsAppLink(booking.guestPhone, message);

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
          </div>
          <textarea
            id="wa-message-box"
            rows={9}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs font-mono-tabular leading-relaxed text-[var(--ink)]"
          />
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
