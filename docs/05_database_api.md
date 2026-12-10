# Database and API

## Tables
All have `id uuid`, `created_at`, `updated_at`.

| Table | Columns | Rules |
|---|---|---|
| staff | username, password_hash, role, totp_secret_enc, active, failed_count, locked_until | username unique |
| staff_sessions | staff_id, token_hash, expires_at, revoked_at | |
| rooms | number, active | number unique |
| bookings | room_id, guest_name, phone, device_limit, check_in_at, check_out_at, status, closed_at | only one booking per room in provisioning, active or revoking (partial unique index). check_out_at > check_in_at |
| wifi_vouchers | booking_id, router_username, secret_enc, status | one per booking |
| activation_codes | booking_id, code_hash, expires_at, used_at, attempts | single use |
| guest_sessions | booking_id, token_hash, device_name, expires_at, revoked_at | |
| calls | booking_id, staff_id, status, started_at, answered_at, ended_at, end_reason | |
| revocation_jobs | booking_id, step, status, attempts, next_run_at, last_error | resumes after restart |
| network_sessions | booking_id, mac, ip, started_at, ended_at, bytes_in, bytes_out | retention applies |
| audit_events | actor_type, actor_id, action, target_type, target_id, result, ip, meta | insert only: app database user has no UPDATE or DELETE |

## REST API (prefix /api)
| Method and path | Who |
|---|---|
| POST /auth/login, POST /auth/logout, GET /auth/me | staff |
| GET/POST/PATCH /rooms | admin writes, staff reads |
| GET/POST/PATCH /staff | admin |
| GET/POST /bookings, GET /bookings/:id | staff |
| POST /bookings/:id/extend | staff |
| POST /bookings/:id/checkout | staff |
| POST /bookings/:id/reissue-code | staff |
| GET /bookings/:id/sessions, GET /calls, GET /health/router | staff |
| GET /audit | admin |
| POST /guest/activate | public, rate limited |
| GET /guest/me, POST /guest/logout | guest |

Error shape: `{ "error": { "code": "ROOM_OCCUPIED", "message": "Room 12 is already occupied" } }`

## Socket events
Guest: `call:request`, `call:cancel`. Staff: `call:accept`, `call:reject`. Both: `call:end`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice`.
Server: `call:incoming`, `call:accepted`, `call:declined`, `call:busy`, `call:ended`, `booking:revoked`, `router:status`.
The server decides who the other party is from the call record. Clients never name a target.
