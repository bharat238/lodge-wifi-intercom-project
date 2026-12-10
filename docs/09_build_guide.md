# Build guide: prompts P00 to P31
One prompt, one feature, one branch. Dates and daily tasks are in the team vault.

## P00
Owner: All

**P00: Understand the project**
The agent reads everything and teaches it back before any code.
```text
Follow AGENTS.md. Task P00. First show a short plan and files to change, then wait for my go.
Read AGENTS.md, README.md and every file in docs/. Write no code. I am Member <number> in docs/10_team_guide.md. Explain in simple English what we are building, how check in, WiFi access, the WhatsApp link, calling and checkout work, my folders and tasks, what I depend on, and the security rules. List anything unclear or conflicting. Then ask me 5 questions to test my understanding.
```
* Done when: You answer the 5 questions correctly
* Check it yourself: Draw the system on paper without looking
* Words to learn: architecture, requirement

## P01
Owner: M1

**P01: Project setup (monorepo)**
One repository holding server, dashboard, guest app and shared code, with automatic checks.
```text
Follow AGENTS.md. Task P01. First show a short plan and files to change, then wait for my go.
Create a pnpm monorepo: apps/server, apps/dashboard, apps/guest, packages/shared, infra/. TypeScript strict with a shared base config. Server: Fastify with GET /api/health and a test. Dashboard and guest: React, Vite, Tailwind, showing only the app name. Root scripts: lint, format, typecheck, test, build. infra/docker-compose.yml with PostgreSQL only, health check, credentials from .env. Add .env.example, .gitignore, a GitHub Actions workflow (frozen lockfile install, lint, typecheck, test, build) and a Run locally section in README. Use current stable versions and read their official setup docs. Branch setup/monorepo.
```
* Done when: lint, typecheck, test, build pass; database container healthy; CI green
* Check it yourself: Run every command yourself on your laptop
* Words to learn: monorepo, CI, lockfile, environment variable

## P02
Owner: M1

**P02: Shared contracts**
Agree the shape of every request and event first, so three people can work in parallel.
```text
Follow AGENTS.md. Task P02. First show a short plan and files to change, then wait for my go.
In packages/shared define Zod schemas and TypeScript types for every REST endpoint, error shape and socket event in docs/05_database_api.md. No server logic. Export example valid objects for use as mock data. Add tests for valid and invalid input.
```
* Done when: Merged; Members 2 and 3 can import the types
* Check it yourself: Send a wrong shape in a test and see it fail
* Words to learn: API contract, schema, validation, mock

## P03
Owner: M1

**P03: Database schema**
Tables, relations and rules that keep data correct even if code has bugs.
```text
Follow AGENTS.md. Task P03. First show a short plan and files to change, then wait for my go.
Add the Drizzle schema and migrations for every table in docs/05_database_api.md, with foreign keys, check constraints, unique indexes and the partial unique index that allows only one open booking per room. Add a seed command for rooms only (no fake guests). Test against a real PostgreSQL.
```
* Done when: Migration runs on an empty database; double occupancy test fails as expected
* Check it yourself: Open the database and try inserting two active bookings for one room
* Words to learn: table, primary key, foreign key, constraint, index, migration, normalization

## P04
Owner: M1

**P04: Staff login and roles**
Who you are (authentication) and what you may do (authorization).
```text
Follow AGENTS.md. Task P04. First show a short plan and files to change, then wait for my go.
Add staff login, logout and me endpoints: Argon2id hashing, random session token stored hashed, HttpOnly Secure SameSite=Strict cookie, Origin check, 30 minute idle timeout, lockout after repeated failures, roles admin and receptionist as a reusable guard. Add a command to create the first admin by prompting for a password. Write tests for each rule.
```
* Done when: All auth tests pass
* Check it yourself: Try 10 wrong passwords; try an admin route as receptionist
* Words to learn: authentication, authorization, hashing, salt, session, cookie, RBAC

## P05
Owner: M2

**P05: Dashboard shell and login**
The frame of the reception website.
```text
Follow AGENTS.md. Task P05. First show a short plan and files to change, then wait for my go.
In apps/dashboard build the layout and login screen using docs/06_ui_ux.md tokens: side menu (Rooms, Calls, History, Admin), protected routes, loading, error and offline states. Use shared types; mock the API until the real login is merged, then switch to it. Keyboard accessible.
```
* Done when: Login works against the real server
* Check it yourself: Use it with keyboard only; stop the server and see the offline message
* Words to learn: component, state, routing, accessibility

## P06
Owner: M2

**P06: Room management**
Admin adds the rooms that can be booked.
```text
Follow AGENTS.md. Task P06. First show a short plan and files to change, then wait for my go.
Add rooms API (list, create, update, deactivate) with admin only writes, and the admin screen. Validate with shared schemas. Tests for permissions and duplicate room numbers.
```
* Done when: Receptionist cannot edit rooms
* Check it yourself: Add the same room number twice
* Words to learn: CRUD, REST, status code

## P07
Owner: M1

**P07: Fake router**
A pretend router, so everyone can build without hardware.
```text
Follow AGENTS.md. Task P07. First show a short plan and files to change, then wait for my go.
Create the RouterGateway interface from docs/03_TRD.md and FakeRouter (in memory) with switches to simulate offline, slow and partial failure. Every method must be safe to run twice. Unit tests.
```
* Done when: Tests cover failure and repeat calls
* Check it yourself: Read the interface and explain each method
* Words to learn: interface, dependency injection, idempotency, test double

## P08
Owner: M1

**P08: Check in API**
One action creates booking, WiFi token and app code.
```text
Follow AGENTS.md. Task P08. First show a short plan and files to change, then wait for my go.
Add POST /bookings and booking reads. In one database transaction create booking (status provisioning), voucher and activation code; then create the router user; on confirmation mark active, on failure keep provisioning with a retry. WiFi token: 8 characters from 23456789ABCDEFGHJKMNPQRSTUVWXYZ using crypto random, stored AES-256-GCM encrypted. Activation code stored hashed. Audit every action.
```
* Done when: Tests: success, room occupied, router offline
* Check it yourself: Look in the database: no readable token
* Words to learn: transaction, encryption, hashing, audit log

## P09
Owner: M2

**P09: Check in screens**
The screen the receptionist uses most.
```text
Follow AGENTS.md. Task P09. First show a short plan and files to change, then wait for my go.
Build rooms list with status, the new check in form (default checkout next day 11:00) and the result screen with token, activation code, QR and a printable slip. Show server errors in plain words. Prevent double submit.
```
* Done when: A check in takes under 60 seconds; slip prints
* Check it yourself: Time a teammate who has never seen it
* Words to learn: form validation, optimistic UI, print CSS

## P10
Owner: M1

**P10: Checkout, extend, expiry**
Remove access reliably, even after a crash.
```text
Follow AGENTS.md. Task P10. First show a short plan and files to change, then wait for my go.
Add extend and checkout endpoints, the expiry job and the revocation worker using the revocation_jobs table, following the booking states in docs/04. Steps: block sessions and codes, disable router user, remove active sessions, remove cookies, remove user, verify. Retry with exponential backoff, alert after 3 failures, resume after restart. Never mark closed without verification.
```
* Done when: Tests: router offline gives revoking then closes; restart mid job resumes
* Check it yourself: Kill the server during checkout and start it again
* Words to learn: state machine, background job, retry, backoff

## P11
Owner: M2

**P11: Booking detail screens**
Extend, check out and see progress.
```text
Follow AGENTS.md. Task P11. First show a short plan and files to change, then wait for my go.
Build booking detail: devices, calls, Extend, Reissue code, Check out with confirmation, live revocation step status and a persistent banner when revocation is pending.
```
* Done when: Pending state is clearly visible with FakeRouter offline
* Check it yourself: Turn router simulation off and watch
* Words to learn: UI states, confirmation dialog

## P12
Owner: M1

**P12: Guest activation API**
The app proves it belongs to a current guest.
```text
Follow AGENTS.md. Task P12. First show a short plan and files to change, then wait for my go.
Add POST /guest/activate (single use code, expiry, 5 attempts per 15 minutes per IP and per code), GET /guest/me and logout. Return an opaque random token stored only as a hash, expiring at checkout. Guest identity comes only from the token. Add reissue code for staff. Tests for reuse, expiry, brute force and access to another booking.
```
* Done when: Reused code rejected; rate limit returns 429
* Check it yourself: Call the API with another booking id
* Words to learn: bearer token, rate limiting, IDOR

## P13
Owner: M3

**P13: Guest app screens**
What the guest sees.
```text
Follow AGENTS.md. Task P13. First show a short plan and files to change, then wait for my go.
In apps/guest build activation, home, calling and in call screens from docs/06 with mock data and every listed error state. Large touch targets. No internet fonts.
```
* Done when: All states reachable from a developer switch
* Check it yourself: Give the phone to a family member
* Words to learn: mobile first, touch target, UX state

## P14
Owner: M3

**P14: Android APK with Capacitor**
Turn the web app into an installable Android app.
```text
Follow AGENTS.md. Task P14. First show a short plan and files to change, then wait for my go.
Add Capacitor Android to apps/guest following current official docs. App id in.lodgelink.guest. Store the guest token with a Keystore backed secure storage plugin (propose options and ask before adding). Add microphone permission handling. Debug builds trust the mkcert CA through a debug only network security config. Document exact build commands in README.
```
* Done when: Debug APK installs and opens on a real phone
* Check it yourself: Uninstall and reinstall on a second phone
* Words to learn: APK, SDK, permission, keystore

## P15
Owner: M3

**P15: Call signaling**
Ringing, accepting and ending, before any audio.
```text
Follow AGENTS.md. Task P15. First show a short plan and files to change, then wait for my go.
Add Socket.IO signaling in apps/server/src/calls: authenticate staff and guest sockets, implement the events in docs/05 with a call state machine (ringing, accepted, ended, missed, declined, busy), 30 second ring timeout, one active call per room. Server chooses the peer. Validate every event. Write calls table. Socket tests.
```
* Done when: Tests prove a guest cannot touch another call
* Check it yourself: Send events with a wrong call id
* Words to learn: WebSocket, event, signaling, finite state machine

## P16
Owner: M3

**P16: TURN server**
A relay that carries the audio safely.
```text
Follow AGENTS.md. Task P16. First show a short plan and files to change, then wait for my go.
Add coturn to infra using the latest patched release. Use time limited credentials (use-auth-secret), issued by the server only for an accepted call. Deny all peers except the server's own relay address, including IPv4 mapped IPv6 forms, disable CLI and multicast, set quotas. Read the current coturn security guidance and explain each setting in comments. Add a script that tries to relay to the router address and expects refusal.
```
* Done when: Relay to router refused; valid call credential works
* Check it yourself: Run the script yourself
* Words to learn: NAT, ICE, STUN, TURN, HMAC

## P17
Owner: M3

**P17: Audio in the guest app**
Real two way voice.
```text
Follow AGENTS.md. Task P17. First show a short plan and files to change, then wait for my go.
Implement WebRTC in the guest app with iceTransportPolicy relay: get microphone, offer, answer, ICE exchange, mute, speaker, end, cleanup of tracks and connections, reconnect handling and clear messages for permission denied.
```
* Done when: Guest voice heard on a test page
* Check it yourself: Make 10 calls in a row; check the mic indicator turns off
* Words to learn: WebRTC, SDP, ICE candidate, media stream

## P18
Owner: M3

**P18: Reception call screen**
Reception answers from the dashboard.
```text
Follow AGENTS.md. Task P18. First show a short plan and files to change, then wait for my go.
In apps/dashboard add the incoming call bar from docs/06 over any page with room number, ringtone, Accept, Decline, in call timer, mute, end, and missed call list. Handle two simultaneous calls (second gets busy). Tell Member 2 before editing dashboard layout.
```
* Done when: Two way audio with internet unplugged
* Check it yourself: Unplug the WAN cable and call
* Words to learn: autoplay policy, concurrency

## P19
Owner: M2

**P19: Real MikroTik router**
Replace the pretend router with the real one.
```text
Follow AGENTS.md. Task P19. First show a short plan and files to change, then wait for my go.
Implement MikroTikRouter for the RouterGateway interface using RouterOS 7 REST over HTTPS with certificate verification against our CA, timeouts, and no credentials in logs. PUT creates, PATCH updates, DELETE removes. Usernames prefixed lg_. Check each path and property against the official manual and this router's version. Add an opt in integration test that uses the real router.
```
* Done when: Check in and checkout change the router as seen in WinBox
* Check it yourself: Watch IP > Hotspot > Users and Active during a test
* Words to learn: REST client, TLS certificate, integration test

## P20
Owner: M2

**P20: Reconcile and session log**
Catch anything left behind and keep records.
```text
Follow AGENTS.md. Task P20. First show a short plan and files to change, then wait for my go.
Add the reconcile job (remove unknown or expired lg_ users, never touch others) and the session sync job writing network_sessions, plus the retention cleanup job using LOG_RETENTION_DAYS.
```
* Done when: A manually created lg_ orphan is removed; a non lg_ user is untouched
* Check it yourself: Create both users in WinBox
* Words to learn: reconciliation, data retention

## P21
Owner: M3

**P21: Revocation in the app**
Checkout ends calls and leaves only a thank you.
```text
Follow AGENTS.md. Task P21. First show a short plan and files to change, then wait for my go.
On revocation end any active call, notify both sides, and make the guest app clear token and data and show only the thank you screen. Also trigger on 401 and when stored checkout time passes. A new stay link must work again.
```
* Done when: Checkout during a call ends it; screen shows only thank you
* Check it yourself: Also test with the phone off WiFi past checkout time
* Words to learn: session invalidation

## P22
Owner: M2

**P22: Send on WhatsApp**
Reception sends link and token in one tap.
```text
Follow AGENTS.md. Task P22. First show a short plan and files to change, then wait for my go.
Add Send on WhatsApp on the check in result and booking detail: preview then open a wa.me link with encoded message containing stay link (code after #), WiFi name, WiFi token and 4 short steps. Validate Indian phone numbers. Ask reception to confirm the number.
```
* Done when: Message arrives correctly on a team phone
* Check it yourself: Send to your own number
* Words to learn: URL encoding, deep link

## P23
Owner: M3

**P23: Download page and App Links**
The link downloads or opens the app.
```text
Follow AGENTS.md. Task P23. First show a short plan and files to change, then wait for my go.
Create a static download page (APK, version, SHA-256, install steps, no guest data, no analytics) and Android App Links for /s with assetlinks.json using the release certificate fingerprint. The app reads the code from the URL fragment and activates.
```
* Done when: New phone downloads; installed phone opens the app
* Check it yourself: Check the fingerprint matches
* Words to learn: App Links, digest, static hosting

## P24
Owner: M1

**P24: History, audit and health**
See what happened and whether the router is alive.
```text
Follow AGENTS.md. Task P24. First show a short plan and files to change, then wait for my go.
Add calls, sessions, audit (admin only) and router health endpoints with pagination, then agree with Member 2 on the screens.
```
* Done when: Receptionist cannot read audit
* Check it yourself: Open page 2 of a long list
* Words to learn: pagination, observability, logging

## P25
Owner: M1

**P25: Admin two factor (optional)**
A second proof for the most powerful account. Skip if behind.
```text
Follow AGENTS.md. Task P25. First show a short plan and files to change, then wait for my go.
Add TOTP two factor for admin: encrypted secret, QR enrolment, verification with a small time window, rate limit, recovery codes stored hashed.
```
* Done when: Login needs the code
* Check it yourself: Test with a phone authenticator
* Words to learn: 2FA, TOTP

## P26
Owner: M1

**P26: End to end tests**
A robot does the whole journey.
```text
Follow AGENTS.md. Task P26. First show a short plan and files to change, then wait for my go.
Add Playwright tests with FakeRouter: admin login, create room, check in, activate guest through API, call signaling, checkout, verify access refused. Run in CI.
```
* Done when: Green in CI
* Check it yourself: Break checkout on purpose and see it fail
* Words to learn: E2E test, regression

## P27
Owner: M1

**P27: Production deployment**
Run it like a real product on the lodge PC.
```text
Follow AGENTS.md. Task P27. First show a short plan and files to change, then wait for my go.
Create production Docker Compose for Caddy, server, PostgreSQL and coturn with restart policies, health checks, non root users, only needed ports published, database not exposed, and a deploy guide a new person can follow from a clean Linux machine. Use docs/11_deployment.md as the base.
```
* Done when: Fresh machine deploys from the guide
* Check it yourself: A teammate follows it without help
* Words to learn: container, reverse proxy, HTTPS, port

## P28
Owner: M1

**P28: Backup and restore**
A backup you never restored is not a backup.
```text
Follow AGENTS.md. Task P28. First show a short plan and files to change, then wait for my go.
Add a daily encrypted pg_dump backup script with rotation and a restore script. Document and test restore into a new database.
```
* Done when: Restore proven
* Check it yourself: Delete a test database and restore it
* Words to learn: backup, restore, RPO, RTO

## P29
Owner: All

**P29: Security review**
Find gaps before someone else does.
```text
Follow AGENTS.md. Task P29. First show a short plan and files to change, then wait for my go.
Review only my folders against every row of docs/07_security.md and AGENTS.md. Report each gap with severity, file and line, and how to reproduce. Do not fix yet. Say what you could not verify.
```
* Done when: Gap list written, then fixed one per prompt
* Check it yourself: Reproduce each gap yourself
* Words to learn: threat model, vulnerability, severity

## P30
Owner: M3

**P30: Signed release APK**
The version you can give to guests.
```text
Follow AGENTS.md. Task P30. First show a short plan and files to change, then wait for my go.
Set up release signing with a keystore kept outside Git, versionCode and versionName, no debug trust settings in release, and a documented build producing the APK and its SHA-256. Check current Google developer verification requirements and tell me what we must register.
```
* Done when: Signed APK installs; release does not trust mkcert
* Check it yourself: Decompile and search for secrets
* Words to learn: code signing, keystore, release build

## P31
Owner: M1

**P31: Documentation**
So a stranger can run and use it.
```text
Follow AGENTS.md. Task P31. First show a short plan and files to change, then wait for my go.
Write the README, a receptionist user manual with screenshots we provide, an admin guide, an API summary and a known limitations list. Only describe features that exist; mark others as planned.
```
* Done when: A friend can follow the manual
* Check it yourself: Compare every claim with the running app
* Words to learn: technical writing

## Helper prompts (use any day)
### H1 Debug
```text
I ran: <command or steps>. I expected: <result>. I got: <exact error>. Do not change code yet. List likely causes, how to confirm each, then propose the smallest fix.
```
### H2 Explain
```text
Explain <file> to me as a beginner, section by section. What breaks if this part is removed? Then ask me 3 questions.
```
### H3 Review a pull request
```text
Review the diff of this branch against AGENTS.md and the task <id>. Report bugs, security problems and missing tests with file and line. Do not edit.
```
### H4 Tests
```text
Write tests for <feature> covering normal, boundary, invalid input, permission and failure cases. Do not change the feature code. Report failures honestly.
```
### H5 The agent was wrong
```text
You did <what>. That is wrong because <reason, evidence>. Do not defend it. Explain the cause, fix only that, add a test that would have caught it.
```
### H6 End of day
```text
Summarise today's changes on this branch: what works (with the command that proves it), what does not, what is unfinished, and the first step for tomorrow.
```
