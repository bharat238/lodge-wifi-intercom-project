import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GuestActivateRequestSchema,
  GuestActivateResponseSchema,
  GuestCreateRequestResponseSchema,
  GuestCreateRequestSchema,
  GuestLodgeInfoResponseSchema,
  GuestMeResponseSchema,
  GuestRequestsResponseSchema,
  toGuestRequestApiKey,
  toServerGuestRequestType,
} from '../src/guest.js';
import { CallAcceptedPayloadSchema, StayUpdatedPayloadSchema } from '../src/socket.js';

function fixture<T>(name: string): T {
  return JSON.parse(
    readFileSync(new URL(`../fixtures/guest/${name}.json`, import.meta.url), 'utf8'),
  ) as T;
}

describe('guest API fixtures and contracts', () => {
  it('parses the Android activation, lodge-info, session, and request fixtures', () => {
    expect(GuestActivateRequestSchema.parse(fixture('activate-request'))).toEqual(
      fixture('activate-request'),
    );
    expect(GuestActivateResponseSchema.parse(fixture('activate-response'))).toEqual(
      fixture('activate-response'),
    );
    expect(GuestLodgeInfoResponseSchema.parse(fixture('lodge-info-response'))).toEqual(
      fixture('lodge-info-response'),
    );
    expect(GuestMeResponseSchema.parse(fixture('me-response'))).toEqual(fixture('me-response'));
    expect(GuestCreateRequestSchema.parse(fixture('create-request'))).toEqual(
      fixture('create-request'),
    );
    expect(GuestCreateRequestResponseSchema.parse(fixture('create-request-response'))).toEqual(
      fixture('create-request-response'),
    );
    expect(GuestRequestsResponseSchema.parse(fixture('requests-response'))).toEqual(
      fixture('requests-response'),
    );
  });

  it('parses the Android realtime fixtures (call accepted and stay updated)', () => {
    expect(CallAcceptedPayloadSchema.parse(fixture('call-accepted'))).toEqual(
      fixture('call-accepted'),
    );
    expect(StayUpdatedPayloadSchema.parse(fixture('stay-updated'))).toEqual(
      fixture('stay-updated'),
    );
  });

  it('normalizes activation codes and rejects unexpected client-supplied ownership fields', () => {
    expect(
      GuestActivateRequestSchema.parse({
        code: ' abcd-2345 ',
        deviceId: '55555555-5555-4555-8555-555555555555',
      }).code,
    ).toBe('ABCD2345');
    expect(
      GuestCreateRequestSchema.safeParse({
        type: 'WATER_BOTTLE',
        bookingId: '33333333-3333-4333-8333-333333333333',
      }).success,
    ).toBe(false);
  });

  it('maps request type keys in both directions', () => {
    expect(toServerGuestRequestType('FRESH_TOWELS')).toBe('fresh_towels');
    expect(toGuestRequestApiKey('late_checkout')).toBe('LATE_CHECKOUT');
  });
});
