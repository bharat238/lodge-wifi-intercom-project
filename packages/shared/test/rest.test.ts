import { describe, expect, it } from 'vitest';
import {
  ApiErrorSchema,
  ChangePasswordRequestSchema,
  AuthMeResponseSchema,
  BookingDetailResponseSchema,
  BookingSessionsResponseSchema,
  CheckoutBookingResponseSchema,
  CreateBookingRequestSchema,
  CreateBookingResponseSchema,
  CreateRoomRequestSchema,
  CreateStaffRequestSchema,
  ExtendBookingRequestSchema,
  GuestActivateRequestSchema,
  GuestActivateResponseSchema,
  GuestMeResponseSchema,
  HealthResponseSchema,
  IdParamSchema,
  ListAuditQuerySchema,
  ListAuditResponseSchema,
  ListBookingsQuerySchema,
  ListBookingsResponseSchema,
  ListCallsQuerySchema,
  ListCallsResponseSchema,
  ListRoomsQuerySchema,
  ListRoomsResponseSchema,
  ListStaffResponseSchema,
  LoginRequestSchema,
  OkResponseSchema,
  PaginationQuerySchema,
  ReissueCodeResponseSchema,
  RevocationJobSchema,
  RoomResponseSchema,
  RouterHealthResponseSchema,
  StaffResponseSchema,
  UpdateRoomRequestSchema,
  UpdateStaffRequestSchema,
  mockData,
} from '../src/index.js';

describe('REST and common contract schemas', () => {
  it('accepts all exported REST and common mock payloads', () => {
    expect(IdParamSchema.parse(mockData.common.idParam)).toEqual(mockData.common.idParam);
    expect(OkResponseSchema.parse(mockData.common.ok)).toEqual(mockData.common.ok);
    expect(HealthResponseSchema.parse(mockData.common.health)).toEqual(mockData.common.health);
    expect(ApiErrorSchema.parse(mockData.common.error)).toEqual(mockData.common.error);

    expect(LoginRequestSchema.parse(mockData.rest.loginRequest)).toEqual(
      mockData.rest.loginRequest,
    );
    expect(AuthMeResponseSchema.parse(mockData.rest.authMeResponse)).toEqual(
      mockData.rest.authMeResponse,
    );
    expect(ListRoomsResponseSchema.parse(mockData.rest.listRoomsResponse)).toEqual(
      mockData.rest.listRoomsResponse,
    );
    expect(CreateRoomRequestSchema.parse(mockData.rest.createRoomRequest)).toEqual(
      mockData.rest.createRoomRequest,
    );
    expect(UpdateRoomRequestSchema.parse(mockData.rest.updateRoomRequest)).toEqual(
      mockData.rest.updateRoomRequest,
    );
    expect(RoomResponseSchema.parse(mockData.rest.roomResponse)).toEqual(
      mockData.rest.roomResponse,
    );
    expect(ListStaffResponseSchema.parse(mockData.rest.listStaffResponse)).toEqual(
      mockData.rest.listStaffResponse,
    );
    expect(CreateStaffRequestSchema.parse(mockData.rest.createStaffRequest)).toEqual(
      mockData.rest.createStaffRequest,
    );
    expect(UpdateStaffRequestSchema.parse(mockData.rest.updateStaffRequest)).toEqual(
      mockData.rest.updateStaffRequest,
    );
    expect(StaffResponseSchema.parse(mockData.rest.staffResponse)).toEqual(
      mockData.rest.staffResponse,
    );
    expect(ListBookingsResponseSchema.parse(mockData.rest.listBookingsResponse)).toEqual(
      mockData.rest.listBookingsResponse,
    );
    expect(CreateBookingRequestSchema.parse(mockData.rest.createBookingRequest)).toEqual(
      mockData.rest.createBookingRequest,
    );
    expect(CreateBookingResponseSchema.parse(mockData.rest.createBookingResponse)).toEqual(
      mockData.rest.createBookingResponse,
    );
    expect(BookingDetailResponseSchema.parse(mockData.rest.bookingDetailResponse)).toEqual(
      mockData.rest.bookingDetailResponse,
    );
    expect(ExtendBookingRequestSchema.parse(mockData.rest.extendBookingRequest)).toEqual(
      mockData.rest.extendBookingRequest,
    );
    expect(CheckoutBookingResponseSchema.parse(mockData.rest.checkoutBookingResponse)).toEqual(
      mockData.rest.checkoutBookingResponse,
    );
    expect(ReissueCodeResponseSchema.parse(mockData.rest.reissueCodeResponse)).toEqual(
      mockData.rest.reissueCodeResponse,
    );
    expect(BookingSessionsResponseSchema.parse(mockData.rest.bookingSessionsResponse)).toEqual(
      mockData.rest.bookingSessionsResponse,
    );
    expect(ListCallsResponseSchema.parse(mockData.rest.listCallsResponse)).toEqual(
      mockData.rest.listCallsResponse,
    );
    expect(RouterHealthResponseSchema.parse(mockData.rest.routerHealthResponse)).toEqual(
      mockData.rest.routerHealthResponse,
    );
    expect(ListAuditResponseSchema.parse(mockData.rest.listAuditResponse)).toEqual(
      mockData.rest.listAuditResponse,
    );
    expect(GuestActivateRequestSchema.parse(mockData.rest.guestActivateRequest)).toEqual(
      mockData.rest.guestActivateRequest,
    );
    expect(GuestActivateResponseSchema.parse(mockData.rest.guestActivateResponse)).toEqual(
      mockData.rest.guestActivateResponse,
    );
    expect(GuestMeResponseSchema.parse(mockData.rest.guestMeResponse)).toEqual(
      mockData.rest.guestMeResponse,
    );
  });

  it('coerces valid query parameters and applies pagination defaults', () => {
    expect(PaginationQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(ListBookingsQuerySchema.parse({ page: '2', limit: '50', status: 'active' })).toEqual({
      page: 2,
      limit: 50,
      status: 'active',
    });

    expect(ListRoomsQuerySchema.parse({ active: 'true' })).toEqual({ active: 'true' });
    expect(ListCallsQuerySchema.parse({ status: 'ringing' })).toEqual({
      page: 1,
      limit: 20,
      status: 'ringing',
    });
    expect(ListAuditQuerySchema.parse({ actorType: 'staff', action: 'booking.create' })).toEqual({
      page: 1,
      limit: 20,
      actorType: 'staff',
      action: 'booking.create',
    });
  });

  it('validates persisted revocation step names and timestamps', () => {
    const job = mockData.rest.checkoutBookingResponse.revocationJob;
    expect(
      RevocationJobSchema.parse({
        ...job,
        steps: [{ step: 'verify_clean', completedAt: job.createdAt }],
      }).steps,
    ).toEqual([{ step: 'verify_clean', completedAt: job.createdAt }]);
    expect(
      RevocationJobSchema.safeParse({
        ...job,
        steps: [{ step: 'verify', completedAt: job.createdAt }],
      }).success,
    ).toBe(false);
  });

  it('normalizes booking phone numbers and strips control characters from guest names', () => {
    const parsed = CreateBookingRequestSchema.parse({
      roomId: mockData.rest.createBookingRequest.roomId,
      guestName: '\u0001Guest Name\u007f',
      guestPhone: '9876543210',
      checkInAt: '2026-12-10T14:00:00+05:30',
      checkOutAt: '2026-12-11T11:00:00+05:30',
    });

    expect(parsed.guestName).toBe('Guest Name');
    expect(parsed.guestPhone).toBe('+919876543210');
    expect(parsed.checkInAt).toBe('2026-12-10T14:00:00+05:30');
    expect(parsed.deviceLimit).toBeUndefined();
  });

  it('rejects invalid inputs across REST schemas', () => {
    expect(IdParamSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
    expect(IdParamSchema.safeParse({ id: mockData.common.idParam.id, extra: true }).success).toBe(
      false,
    );

    expect(
      ApiErrorSchema.safeParse({ error: { code: 'UNKNOWN_ERROR', message: 'fail' } }).success,
    ).toBe(false);

    expect(
      LoginRequestSchema.safeParse({
        username: 'reception1',
        password: 'pw',
        totp: 'abc',
      }).success,
    ).toBe(false);
    expect(
      ChangePasswordRequestSchema.safeParse({
        currentPassword: 'current-password',
        newPassword: 'too-short',
      }).success,
    ).toBe(false);

    expect(UpdateRoomRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateStaffRequestSchema.safeParse({}).success).toBe(false);

    expect(
      CreateStaffRequestSchema.safeParse({
        username: 'admin2',
        password: 'short',
        role: 'admin',
      }).success,
    ).toBe(false);

    expect(
      CreateStaffRequestSchema.safeParse({
        username: 'admin2',
        password: 'strong-enough-password',
        role: 'superadmin',
      }).success,
    ).toBe(false);

    expect(
      CreateBookingRequestSchema.safeParse({
        ...mockData.rest.createBookingRequest,
        guestPhone: 'invalid-phone',
      }).success,
    ).toBe(false);

    expect(
      CreateBookingRequestSchema.safeParse({
        ...mockData.rest.createBookingRequest,
        deviceLimit: 0,
      }).success,
    ).toBe(false);

    expect(
      ExtendBookingRequestSchema.safeParse({
        newCheckOutAt: '10-12-2026',
        reason: 'Guest requested it',
      }).success,
    ).toBe(false);

    expect(GuestActivateRequestSchema.safeParse({ code: '12' }).success).toBe(false);
    expect(
      GuestActivateRequestSchema.safeParse({ code: 'ABCD1234', roomNumber: '101' }).success,
    ).toBe(false);

    expect(PaginationQuerySchema.safeParse({ page: 0, limit: 200 }).success).toBe(false);
  });
});
