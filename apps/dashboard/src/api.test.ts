import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockData } from '@lodgelink/shared';
import { ApiError, api, isServerUnavailable } from './api.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('dashboard API client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('uses cookie credentials and keeps the CSRF token for protected requests in memory', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(mockData.rest.authMeResponse))
      .mockResolvedValueOnce(jsonResponse(mockData.rest.authMeResponse))
      .mockResolvedValueOnce(jsonResponse(mockData.rest.createBookingResponse))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await api.login({ username: 'reception1', password: 'strong-password' });
    await api.currentStaff();
    const created = await api.createBooking(mockData.rest.createBookingRequest);
    await api.changePassword({
      currentPassword: 'old-password',
      newPassword: 'new-password-long-enough',
    });
    await api.logout();

    const calls = fetchMock.mock.calls;
    expect(calls).toHaveLength(5);
    expect(calls[0]?.[0]).toBe('/api/auth/login');
    expect(calls[0]?.[1]?.credentials).toBe('include');
    expect(calls[2]?.[0]).toBe('/api/bookings');
    expect(calls[2]?.[1]?.credentials).toBe('include');
    expect(new Headers(calls[2]?.[1]?.headers).get('x-csrf-token')).toBe(
      mockData.rest.authMeResponse.csrfToken,
    );
    expect(JSON.parse(String(calls[2]?.[1]?.body))).toEqual(mockData.rest.createBookingRequest);
    expect(created.whatsapp.link).toBe(mockData.rest.createBookingResponse.whatsapp.link);
    expect(calls[3]?.[0]).toBe('/api/auth/change-password');
    expect(new Headers(calls[3]?.[1]?.headers).get('x-csrf-token')).toBe(
      mockData.rest.authMeResponse.csrfToken,
    );
    expect(calls[4]?.[0]).toBe('/api/auth/logout');
    expect(new Headers(calls[4]?.[1]?.headers).get('x-csrf-token')).toBe(
      mockData.rest.authMeResponse.csrfToken,
    );
  });

  it('classifies gateway failures as offline but keeps authorization errors distinct', () => {
    expect(isServerUnavailable(new TypeError('fetch failed'))).toBe(true);
    expect(isServerUnavailable(new ApiError('Bad gateway', 502, 'HTTP_ERROR'))).toBe(true);
    expect(isServerUnavailable(new ApiError('Session expired', 401, 'UNAUTHENTICATED'))).toBe(
      false,
    );
  });

  it('rejects invalid booking data before sending a request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      api.createBooking({
        ...mockData.rest.createBookingRequest,
        guestPhone: 'not-a-mobile-number',
      }),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loads booking details with cookie credentials and rejects invalid IDs locally', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock.mockResolvedValueOnce(jsonResponse(mockData.rest.bookingDetailResponse));
    vi.stubGlobal('fetch', fetchMock);

    const result = await api.getBookingDetail(mockData.rest.bookingDetailResponse.booking.id);
    expect(result).toEqual(mockData.rest.bookingDetailResponse);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/bookings/${mockData.rest.bookingDetailResponse.booking.id}`,
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('GET');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('include');
    expect(() => api.getBookingDetail('not-a-uuid')).toThrow();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('sends the server contract field for TOTP and preserves API error details', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(mockData.rest.authMeResponse))
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'TOTP_REQUIRED', message: 'TOTP code is required' } }, 401),
      );
    vi.stubGlobal('fetch', fetchMock);

    await api.login({ username: 'admin', password: 'strong-password', totp: '123456' });
    const loginBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      totp?: string;
      totpCode?: string;
    };
    expect(loginBody.totp).toBe('123456');
    expect(loginBody.totpCode).toBeUndefined();

    await expect(
      api.login({ username: 'admin', password: 'strong-password' }),
    ).rejects.toMatchObject({
      code: 'TOTP_REQUIRED',
      message: 'TOTP code is required',
      status: 401,
    });
  });
});
