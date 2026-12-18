import {
  ApiErrorSchema,
  ApkReleaseResponseSchema,
  AuthMeResponseSchema,
  BookingDetailResponseSchema,
  ChangePasswordRequestSchema,
  BookingResponseSchema,
  CancelBookingRequestSchema,
  CheckoutBookingRequestSchema,
  CheckoutBookingResponseSchema,
  CreateBookingRequestSchema,
  CreateBookingResponseSchema,
  ExtendBookingRequestSchema,
  ListApkReleasesResponseSchema,
  ListCallsResponseSchema,
  ReissueCodeResponseSchema,
  ListRoomsResponseSchema,
  LoginRequestSchema,
  UuidSchema,
} from '@lodgelink/shared';
import type {
  ApkReleaseResponse,
  AuthMeResponse,
  BookingDetailResponse,
  ChangePasswordRequest,
  CancelBookingRequest,
  CheckoutBookingRequest,
  ExtendBookingRequest,
  ListApkReleasesResponse,
  ListCallsResponse,
  CreateBookingRequest,
  CreateBookingResponse,
  ListRoomsResponse,
  LoginRequest,
} from '@lodgelink/shared';

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
let csrfToken: string | null = null;

interface ResponseSchema<T> {
  parse(value: unknown): T;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function staffFetch(path: string, method = 'GET', body?: unknown): Promise<Response> {
  const text = body === undefined ? undefined : JSON.stringify(body);
  return send(path, method, text);
}

export function isServerUnavailable(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof ApiError && [502, 503, 504].includes(error.status))
  );
}

function requestHeaders(method: string, body?: string): Headers {
  const headers = new Headers({ accept: 'application/json' });
  if (body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  if (method !== 'GET' && csrfToken) {
    headers.set('x-csrf-token', csrfToken);
  }
  return headers;
}

async function send(path: string, method: string, body?: string): Promise<Response> {
  return fetch(`${apiBaseUrl}${path}`, {
    method,
    body,
    headers: requestHeaders(method, body),
    credentials: 'include',
  });
}

async function apiError(response: Response): Promise<ApiError> {
  const body = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return new ApiError(
      `Request failed with status ${response.status}`,
      response.status,
      'HTTP_ERROR',
    );
  }
  const parsed = ApiErrorSchema.safeParse(payload);
  if (!parsed.success) {
    return new ApiError(
      `Request failed with status ${response.status}`,
      response.status,
      'HTTP_ERROR',
    );
  }
  return new ApiError(parsed.data.error.message, response.status, parsed.data.error.code);
}

async function requestJson<T>(
  path: string,
  method: string,
  schema: ResponseSchema<T>,
  body?: string,
): Promise<T> {
  const response = await send(path, method, body);
  if (!response.ok) {
    if (response.status === 401) {
      csrfToken = null;
    }
    throw await apiError(response);
  }
  return schema.parse(await response.json());
}

async function requestForm<T>(path: string, form: FormData, schema: ResponseSchema<T>): Promise<T> {
  const headers = new Headers({ accept: 'application/json' });
  if (csrfToken) {
    headers.set('x-csrf-token', csrfToken);
  }
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    body: form,
    headers,
    credentials: 'include',
  });
  if (!response.ok) {
    if (response.status === 401) {
      csrfToken = null;
    }
    throw await apiError(response);
  }
  return schema.parse(await response.json());
}

async function requestNoContent(path: string, body: string): Promise<void> {
  const response = await send(path, 'POST', body);
  if (!response.ok) {
    if (response.status === 401) {
      csrfToken = null;
    }
    throw await apiError(response);
  }
  if (response.status !== 204) {
    throw new ApiError(
      'The server returned an unexpected response',
      response.status,
      'INVALID_RESPONSE',
    );
  }
}

export const api = {
  async login(input: LoginRequest): Promise<AuthMeResponse> {
    const body = LoginRequestSchema.parse(input);
    const session = await requestJson(
      '/api/auth/login',
      'POST',
      AuthMeResponseSchema,
      JSON.stringify(body),
    );
    csrfToken = session.csrfToken;
    return session;
  },

  async currentStaff(): Promise<AuthMeResponse> {
    const session = await requestJson('/api/auth/me', 'GET', AuthMeResponseSchema);
    csrfToken = session.csrfToken;
    return session;
  },

  async changePassword(input: ChangePasswordRequest): Promise<void> {
    const body = ChangePasswordRequestSchema.parse(input);
    await requestNoContent('/api/auth/change-password', JSON.stringify(body));
  },

  async logout(): Promise<void> {
    await requestNoContent('/api/auth/logout', JSON.stringify({}));
    csrfToken = null;
  },

  async createBooking(input: CreateBookingRequest): Promise<CreateBookingResponse> {
    const body = CreateBookingRequestSchema.parse(input);
    return requestJson('/api/bookings', 'POST', CreateBookingResponseSchema, JSON.stringify(body));
  },

  listRooms(): Promise<ListRoomsResponse> {
    return requestJson('/api/rooms?active=true', 'GET', ListRoomsResponseSchema);
  },

  getBookingDetail(bookingId: string): Promise<BookingDetailResponse> {
    const id = UuidSchema.parse(bookingId);
    return requestJson(`/api/bookings/${id}`, 'GET', BookingDetailResponseSchema);
  },

  listCalls(): Promise<ListCallsResponse> {
    return requestJson('/api/calls', 'GET', ListCallsResponseSchema);
  },

  extendBooking(bookingId: string, input: ExtendBookingRequest) {
    const id = UuidSchema.parse(bookingId);
    const body = ExtendBookingRequestSchema.parse(input);
    return requestJson(
      `/api/bookings/${id}/extend`,
      'POST',
      BookingResponseSchema,
      JSON.stringify(body),
    );
  },

  checkoutBooking(bookingId: string, input: CheckoutBookingRequest = {}) {
    const id = UuidSchema.parse(bookingId);
    const body = CheckoutBookingRequestSchema.parse(input);
    return requestJson(
      `/api/bookings/${id}/checkout`,
      'POST',
      CheckoutBookingResponseSchema,
      JSON.stringify(body),
    );
  },

  cancelBooking(bookingId: string, input: CancelBookingRequest) {
    const id = UuidSchema.parse(bookingId);
    const body = CancelBookingRequestSchema.parse(input);
    return requestJson(
      `/api/bookings/${id}/cancel`,
      'POST',
      BookingResponseSchema,
      JSON.stringify(body),
    );
  },

  reissueCode(bookingId: string) {
    const id = UuidSchema.parse(bookingId);
    return requestJson(`/api/bookings/${id}/reissue-code`, 'POST', ReissueCodeResponseSchema, '{}');
  },

  listApkReleases(): Promise<ListApkReleasesResponse> {
    return requestJson('/api/apk', 'GET', ListApkReleasesResponseSchema);
  },

  uploadApkRelease(input: {
    file: File;
    versionName: string;
    versionCode: number;
  }): Promise<ApkReleaseResponse> {
    const form = new FormData();
    form.append('versionName', input.versionName.trim());
    form.append('versionCode', String(input.versionCode));
    form.append('file', input.file, input.file.name);
    return requestForm('/api/apk', form, ApkReleaseResponseSchema);
  },

  makeCurrentApkRelease(releaseId: string): Promise<ApkReleaseResponse> {
    const id = UuidSchema.parse(releaseId);
    return requestJson(`/api/apk/${id}/make-current`, 'POST', ApkReleaseResponseSchema, '{}');
  },
};
