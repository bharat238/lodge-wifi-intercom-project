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

  it('uploads an APK as multipart with the CSRF header and marks a release current', async () => {
    const release = {
      id: 'c1a2b3c4-d5e6-4f70-8a9b-0c1d2e3f4a5b',
      versionName: '1.0.0',
      versionCode: 7,
      fileName: 'lodgelink-7.apk',
      sha256: 'a'.repeat(64),
      sizeBytes: 1234,
      isCurrent: false,
      uploadedBy: '3d7f2a90-11c4-4c1e-8f1e-9a0b1c2d3e4f',
      createdAt: '2026-12-17T06:00:00.000Z',
    };
    const fetchMock = vi.fn<typeof fetch>();
    fetchMock
      .mockResolvedValueOnce(jsonResponse(mockData.rest.authMeResponse))
      .mockResolvedValueOnce(jsonResponse({ releases: [release] }))
      .mockResolvedValueOnce(jsonResponse({ release }))
      .mockResolvedValueOnce(jsonResponse({ release: { ...release, isCurrent: true } }));
    vi.stubGlobal('fetch', fetchMock);

    await api.login({ username: 'admin', password: 'strong-password' });
    const listed = await api.listApkReleases();
    expect(listed.releases).toHaveLength(1);

    const file = new File([new Uint8Array([1, 2, 3])], 'lodgelink-7.apk', {
      type: 'application/vnd.android.package-archive',
    });
    const uploaded = await api.uploadApkRelease({ file, versionName: ' 1.0.0 ', versionCode: 7 });
    expect(uploaded.release.versionCode).toBe(7);

    const current = await api.makeCurrentApkRelease(release.id);
    expect(current.release.isCurrent).toBe(true);

    const calls = fetchMock.mock.calls;
    expect(calls[1]?.[0]).toBe('/api/apk');
    expect(calls[1]?.[1]?.method).toBe('GET');
    expect(calls[2]?.[0]).toBe('/api/apk');
    expect(calls[2]?.[1]?.method).toBe('POST');
    expect(calls[2]?.[1]?.credentials).toBe('include');
    const uploadHeaders = new Headers(calls[2]?.[1]?.headers);
    expect(uploadHeaders.get('x-csrf-token')).toBe(mockData.rest.authMeResponse.csrfToken);
    expect(uploadHeaders.get('content-type')).toBeNull();
    const form = calls[2]?.[1]?.body as FormData;
    expect(form.get('versionName')).toBe('1.0.0');
    expect(form.get('versionCode')).toBe('7');
    expect((form.get('file') as File).name).toBe('lodgelink-7.apk');
    expect(calls[3]?.[0]).toBe(`/api/apk/${release.id}/make-current`);
    expect(new Headers(calls[3]?.[1]?.headers).get('x-csrf-token')).toBe(
      mockData.rest.authMeResponse.csrfToken,
    );
  });
});
