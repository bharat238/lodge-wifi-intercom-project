import { describe, expect, it } from 'vitest';
import { buildWelcomeMessage, buildWhatsAppUrl } from './messages';

describe('messages', () => {
  it('builds the welcome message with formatted access code and APK link', () => {
    const message = buildWelcomeMessage({
      hotelName: 'Grand Lodge',
      apkUrl: 'https://demo.web.app/download/lodgelink.apk',
      accessCode: 'ABCDEFGHJK',
      checkInMs: Date.UTC(2026, 11, 22, 10, 0),
      checkOutMs: Date.UTC(2026, 11, 23, 5, 30),
    });

    expect(message).toContain('Welcome to Grand Lodge.');
    expect(message).toContain('https://demo.web.app/download/lodgelink.apk');
    expect(message).toContain('access code ABCDE-FGHJK.');
    expect(message).toContain('Valid from ');
    expect(message).toContain(' to ');
  });

  it('builds a WhatsApp wa.me link with normalized phone and encoded message', () => {
    const url = buildWhatsAppUrl('98765-43210', 'Hello & welcome!');
    expect(url).toBe('https://wa.me/919876543210?text=Hello%20%26%20welcome!');
  });
});
