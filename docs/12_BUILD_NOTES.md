# Build and verification notes

## Router gateway — UNVERIFIED against RouterOS

The MikroTik model is not confirmed, and no RouterOS device or CHR VM was available for this slice.
The adapter uses RouterOS 7 REST conventions and must remain disabled in deployment; keep
`ROUTER_MODE=fake` until the router model and endpoint behavior are confirmed. Automated tests use a
mock REST transport and `FakeRouterGateway`; they do not prove compatibility with a real router.

Manual verification required before enabling `ROUTER_MODE=mikrotik`:

1. Confirm the router is running RouterOS 7 and has `www-ssl` enabled only on the management network.
2. Export the router CA certificate and configure its path, HTTPS origin, dedicated API username and
   password, hotspot server, and profile through environment variables. Do not disable TLS checks.
3. Use a test booking and verify create/read/update/disable/delete for a hotspot user, active session,
   cookie, host, and expiry scheduler. Confirm all REST response field names against the router.
4. Verify a scheduler expires a test account at the configured Asia/Kolkata checkout time.
5. Run revocation against the test account and verify read-back reports no user, session, cookie, host,
   or scheduler. Record RouterOS version and observed results here before enabling the adapter.

## Booking workers

The activation, expiry, and revocation workers are implemented with FakeRouter tests. Database-backed
worker execution is **UNVERIFIED** until the conditional PostgreSQL integration suite runs against a
test database.

Manual verification:

1. Apply migrations with `pnpm --filter @lodgelink/server db:migrate`.
2. Set `DATABASE_URL` to a disposable PostgreSQL database and run
   `pnpm --filter @lodgelink/server exec vitest run test/db.integration.test.ts`.
3. Use a FakeRouter test booking to verify activation does not occur before check-in, succeeds at the
   inclusive check-in time, and has a router expiry exactly at checkout.
4. Verify expiry immediately revokes guest sessions and ends active calls. Confirm failed or dirty
   router cleanup leaves the booking `revoking`; only a clean router read-back may close it and wipe
   the stored WiFi-token ciphertext.
5. Restart the server with a claimed job and confirm the stale lease is recovered. Run two server
   instances and confirm `SKIP LOCKED` prevents simultaneous claims.
