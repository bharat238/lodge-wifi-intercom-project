# Database and API

## Tables
Identifiers are UUIDs unless the table explicitly uses a sequence or a singleton key. Timestamp columns
use `timestamptz` and are stored in UTC. The Drizzle schema and migration are the source of truth.

| Table | Columns | Rules |
|---|---|---|
| staff_users | username, display_name, role, password_hash, totp_secret_enc, recovery_code_hashes, is_active, failed_login_count, locked_until, last_login_at, must_change_password | UUID id; case-insensitive unique username; roles are receptionist, manager or admin |
| staff_sessions | staff_id, token_hash, expires_at, last_seen_at, ip, user_agent, revoked_at | unique hashed token; deleting staff cascades sessions |
| rooms | room_number, floor, room_type, is_active, notes | unique room number |
| lodge_settings | lodge_name, wifi_ssid, default_checkout_time, portal_base_url, api_base_url, device_limit_default, whatsapp_mode, timezone, lodge information | singleton `id = 1`; defaults use lodge.lan, 11:00 and Asia/Kolkata |
| bookings | room_id, guest_name, guest_phone_e164, check_in_at, check_out_at, stay_range, status, device_limit, router_username, wifi_token_enc, wifi_token_key_id, activation_code_hash, activation_code_used_count, activation_expires_at, guest_sessions_revoked_at, router_provisioned_at, closed_at, cancelled_at, created_by | status and time checks; GiST exclusion constraint prevents overlapping stays in a room; room-based router username remains unique until closed or cancelled; secrets are encrypted or hashed |
| guest_sessions | booking_id, token_hash, device_id_hash, device_label, created_at, last_seen_at, revoked_at | session and device identifiers are stored as hashes |
| guest_requests | booking_id, room_id, type, note, status, handled_by, created_at, updated_at | request note limited to 200 characters |
| calls | booking_id, room_id, state, outcome, accepted_by, started_at, answered_at, ended_at, duration_seconds | call state and outcome are enums |
| callback_requests | booking_id, call_id, status, created_at, done_by | status is open or done |
| router_sessions | booking_id, mac, ip, device_label, first_seen_at, last_seen_at, bytes_in, bytes_out, is_active | router observations; retained according to policy |
| revocation_jobs | booking_id, status, attempts, next_attempt_at, steps, last_error, created_at, done_at | one job per booking; stays revoking until router read-back is clean |
| provision_jobs | booking_id, status, attempts, next_attempt_at, last_error | one job per booking |
| whatsapp_outbox | booking_id, to_phone_e164, mode, body, status, provider_message_id, attempts, created_at, sent_at | message body must be encrypted at rest or purged within 24 hours |
| apk_releases | version_name, version_code, file_path, sha256, size_bytes, is_current, uploaded_by, created_at | version code unique |
| audit_log | at, actor_type, actor_id, action, entity_type, entity_id, ip, detail | append-only trigger and app-role UPDATE/DELETE/TRUNCATE revocation; no secrets |
| router_health | at, ok, latency_ms, detail | sequence id |
| settings_secrets_meta | key_id, created_at, retired_at | tracks encryption key lifecycle |

## Seed policy
Production setup does not run the development seed. `pnpm --filter @lodgelink/server db:seed:dev`
refuses to run when `NODE_ENV=production` and seeds rooms only; it never creates staff accounts,
bookings, activation codes or WiFi tokens. Create the first production administrator using the
interactive `create-admin` CLI, not an HTTP claim endpoint.

## REST API (prefix /api)
| Method and path | Who |
|---|---|
| POST /auth/login, POST /auth/logout, GET /auth/me | staff |
| POST /auth/change-password, POST /auth/totp/setup, POST /auth/totp/verify, POST /auth/totp/disable | staff |
| GET/POST/PATCH /rooms | admin writes, staff reads |
| GET/POST/PATCH /staff | admin |
| GET /bookings, GET /bookings/:id | staff |
| POST /bookings | staff |
| POST /bookings/:id/extend, POST /bookings/:id/checkin-now | staff |
| POST /bookings/:id/checkout, POST /bookings/:id/cancel | staff |
| POST /bookings/:id/reissue-code | staff |
| GET /bookings/:id/sessions, GET /calls, GET /health/router | staff |
| GET /audit | admin |
| GET /guest/lodge-info | public |
| POST /guest/activate | public, rate limited |
| GET /guest/me, GET/POST /guest/requests, POST /guest/logout | guest bearer token |

## Staff authentication
Staff usernames are case-insensitive. Roles are hierarchical: admin > manager > receptionist.
`POST /auth/login` accepts `username`, `password`, and optional six-digit `totp`; successful login
and `GET /auth/me` return `staff`, `csrfToken`, and `mustChangePassword`. The dashboard keeps the
CSRF token in memory and sends the opaque session only as the HttpOnly cookie. A session with
`mustChangePassword: true` must change its password before dashboard data is loaded.
For local dashboard development, Vite proxies `/api` to `http://127.0.0.1:3000`; configure
`APP_ORIGIN` as `http://localhost:5173`. Production uses the same-origin Caddy host.
Login creates a random opaque session
cookie (`HttpOnly`, `Secure`, `SameSite=Strict`) while only its SHA-256 hash is stored. Sessions
expire after 30 minutes idle or 12 hours absolute. State-changing authenticated requests require the
configured exact `Origin` and an HMAC CSRF token. Auth responses use `Cache-Control: no-store`.

Login allows five failed attempts per minute per IP; five account failures lock the account for
15 minutes. Administrators must use TOTP. Staff can enroll TOTP with `POST /auth/totp/setup` and
`POST /auth/totp/verify`; only non-admin staff can disable it. TOTP secrets are AES-GCM encrypted
with their token-encryption key ID recorded. Password changes require the current password and a
minimum 12-character, non-common password.

Create the first administrator only through the interactive CLI:
`pnpm --filter @lodgelink/server create-admin`. It creates an administrator with TOTP enabled and
prints the one-time authenticator enrollment URI; there is no public bootstrap endpoint.

`GET /rooms?active=true` returns active rooms with each room's earliest scheduled, provisioning,
active, or revoking booking whose check-out is still in the future, plus the count of active
router-session observations for that
booking. The response omits WiFi tokens, router usernames, activation codes, and guest session
tokens. The endpoint requires an authenticated staff session; callers may omit `active` to include
inactive rooms.

`GET /bookings/:id` requires an authenticated staff session and a UUID booking ID. It returns the
booking and room, guest-device summaries, call history, and persisted revocation-job steps. It never
returns Wi-Fi tokens, router usernames, activation codes, guest-session tokens, or device hashes.
`voucherStatus` is `null` while router state is not confirmed; it reports `revoked` only after
revocation completes and the booking is closed following router read-back. Refresh the detail view
to load the latest persisted job progress.

Error shape: `{ "error": { "code": "ROOM_NOT_AVAILABLE", "message": "Room is not available for these stay dates" } }`

Booking creation accepts Indian mobile numbers in 10-digit or `+91` form and stores E.164. Dates
must be ISO 8601 with an offset; check-out must be after check-in and within 60 days. The server
returns the WiFi token and activation code once, encrypted/hashed in storage, plus a manual `wa.me`
message link. A new booking remains `scheduled`; it is not `active` until later router provisioning
and read-back confirm it. Check-out immediately marks the booking `revoking`, invalidates guest
sessions, and queues a revocation job. It is not complete until the router worker confirms clean
state. Receptionists may extend by up to three hours; managers and admins can extend further, within
the 60-day stay limit. Only future scheduled bookings can be cancelled.
The extension route persists the new checkout and activation expiry, updates connected guest
checkout timers, and emits `stay:updated`; router scheduler updates remain pending router integration.

## Guest API
`GET /guest/lodge-info` returns the configured lodge name, WiFi SSID, reception hours, help text, and
server time without exposing booking data or secrets. Activation uses `POST /guest/activate` with a
normalized activation code, install UUID, and optional device label. It returns a random bearer token
once; only its SHA-256 hash and the device identifier hash are stored. Concurrent guest sessions are
limited by the booking's device limit. Logging out releases one device slot, so the activation code
can be used again during the same stay.

All authenticated guest endpoints require `Authorization: Bearer <token>` and derive booking and
room ownership from that session. `/guest/me` returns the current stay, WiFi token, requests, and
server time; `/guest/requests` lists or creates requests for that booking. Request types use the
Android keys `WATER_BOTTLE`, `FRESH_TOWELS`, `ROOM_CLEANING`, and `LATE_CHECKOUT`. At most three
requested/confirmed requests of one type may remain open, and each guest session may create at most
ten requests per hour.

Guest activation and session access are allowed only while
`check_in_at <= server_time < check_out_at`, with booking status `active` and guest sessions not
revoked. Before check-in, activation and session reads return `403 NOT_YET_CHECKED_IN`; at or after
checkout, they return `410 STAY_ENDED` without guest or booking details. Activation is limited to ten
attempts per IP per minute and ten failed attempts per activation-code hash per fifteen minutes;
guest API traffic is also capped at 300 requests per IP and per session per minute. Rate-limit
counters are bounded in-process memory and reset on server restart.

## Socket events
Socket.IO uses `/socket.io` and the `/guest` or `/staff` namespace. The exact configured
`APP_ORIGIN` is required. Guest sockets authenticate with `{ "token": "<guest bearer token>" }`;
staff sockets use the `ll_sid` session cookie. Both identities and the guest stay window are
revalidated for protected events. No guest socket can connect before check-in or remain connected
at/after checkout.

Guest events: `call:request`, `call:cancel`, `call:callback`, `call:end`, `webrtc:offer`,
`webrtc:ice`. Staff events: `call:accept`, `call:reject`, `call:connected`, `call:end`,
`webrtc:answer`, `webrtc:ice`. Server events include `call:incoming`, `call:ringing`,
`call:accepted`, `call:declined`, `call:busy`, `call:gone`, `call:taken`, `call:ended`,
`call:logged`, `callback:queued`, `callback:new`, `booking:revoked`, `stay:updated`,
`booking:updated`, `job:updated`, `request:new`, `request:updated`, `router:status`, and
`socket:error`.

The server derives booking, room, and peer identities from authenticated sessions and persisted call
records; clients cannot choose a target or booking. Calls ring for at most 30 seconds, each booking
has at most one open call, and a staff member can accept one call at a time. WebRTC signaling goes
only to the two authenticated call peers; early guest ICE is buffered for at most 10 seconds.
Callback requests for the same booking are de-duplicated for 10 minutes. TURN credentials are
issued per call and role in `call:accepted` (`turnUrl`, `turnUrls`, `turnUsername`, `turnPassword`,
`ttl`), with expiry clamped to checkout. Staff receive router health as `{ ok, latencyMs, at }`
every 15 seconds and the latest status on connection. Guest service-request creation emits
`request:new`; booking and provisioning/revocation worker changes emit `booking:updated` and
`job:updated` (revocation progress is also sent as `booking:revoked` to staff).
