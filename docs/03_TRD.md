# Technical Requirements Document

## Stack and reasons
| Layer | Choice | Reason |
|---|---|---|
| Language | TypeScript everywhere | One language for the whole team, shared types |
| Server | Node.js 24.7+, Fastify, Socket.IO, Zod | Node 24.7+ provides the built-in Argon2id API |
| Database | PostgreSQL with Drizzle | Booking data is relational. Team already knows Postgres through Supabase |
| Dashboard | React, Vite, Tailwind | Existing skill |
| Android | React inside Capacitor | One skill set, produces an APK |
| Voice | WebRTC, coturn | Encrypted audio on the local network |
| Proxy | Caddy | HTTPS |
| Router | MikroTik RouterOS 7, REST API over HTTPS | Built in hotspot |
| Deploy | Docker Compose on a mini PC (Linux) | Repeatable |

Cloud Supabase is not used because the intercom must work without internet.
The earlier proposal named Flutter and MongoDB. If the team accepts this stack, update that document so both match.

## Components
* **apps/server:** REST API, signaling, scheduler, router gateway, audit.
* **apps/dashboard:** reception and admin web app.
* **apps/guest:** Capacitor Android app.
* **packages/shared:** Zod schemas, event names, types.
* **infra/:** compose file, Caddyfile, coturn config, backup script, router notes.

## RouterGateway interface
The server uses `ping, createGuestUser, getGuestUser, setGuestUserExpiry, disableGuestUser,
removeGuestUser, removeScheduler, listActiveSessions, dropActiveSessions, listCookies, dropCookies,
listHosts, dropHosts, verifyClean, verifyProvisioned`. Every operation is idempotent and all router
access goes through this interface.

Implementations are `FakeRouterGateway` (in memory, for development and tests) and
`MikrotikRestGateway` (RouterOS 7 REST over HTTPS with a configured CA). `ROUTER_MODE` selects the
implementation; production refuses fake mode unless `ALLOW_FAKE_ROUTER=true` is explicitly set.
Fake-router control and state routes are registered only in test mode.

## Jobs
| Job | Every | Does |
|---|---|---|
| activation | 10 s | Provisions due bookings at check-in, verifies router state, then marks them active |
| expiry | 5 s | Closes bookings that expired before activation; otherwise immediately revokes guest sessions and queues router revocation |
| revocation | 5 s | Applies idempotent cleanup steps, reads router state back, and closes the booking only when clean |

Workers claim jobs transactionally with `FOR UPDATE SKIP LOCKED`; five-minute leases recover jobs left running after a process crash. Failed router operations retry after 5 s, 15 s, 60 s, then every 5 min. The router's scheduled expiry remains the hard checkout boundary while the server worker performs cleanup. Extending an active stay queues an idempotent provisioning update so the router expiry is synchronized. Reconciliation, session synchronization, retention cleanup, staff failure alerts, and Socket.IO worker-event delivery are not implemented yet.

## APK delivery and stay link
* **Download page:** a small static page on public HTTPS hosting, with the signed APK, version, SHA 256 and install steps. It must be public because the guest may be on mobile data when the message arrives. It holds no guest data.
* **Stay link:** `https://get.YOURDOMAIN/s#CODE`. The code sits after `#`, so it is not sent to the web host. Android App Links (with `assetlinks.json`) open the installed app.
* **WhatsApp:** use a click to chat link (`https://wa.me/<number>?text=<message>`). The receptionist presses Send in WhatsApp. No paid WhatsApp API needed.
* **After checkout:** the app clears its session and token when it gets `booking:revoked`, receives 401, or the stored checkout time passes. The last rule covers a guest who has already left the lodge network. Early checkout while the app is closed and away from the lodge shows on next contact; the server has already blocked access.
* **Developer verification:** Google is extending verification to sideloaded apps worldwide from 2027. Plan to register the app. Check https://developer.android.com/developer-verification

## Time
Store UTC, show Asia/Kolkata. Server and router must keep correct time (NTP). The server serves time to the router so it stays correct without internet.

## HTTPS
Android and browsers need a trusted certificate. Use a real domain, get a Let's Encrypt certificate through the DNS challenge, and add a static DNS entry on the router pointing that name to the server's local address. Renewal needs internet, so monitor the expiry date. For development use mkcert, trusted by debug builds only.

## Configuration (.env.example)
The server validates configuration with Zod at startup and refuses placeholder secrets or unsafe production router settings. Replace all `REPLACE_*` values before starting it.

Required settings include `DATABASE_URL`, `TOKEN_ENC_KEY_1`, `SESSION_PEPPER`, and `TURN_SECRET`. Router and WhatsApp Cloud settings are required only when their corresponding modes are enabled. See [.env.example](../.env.example) for the full validated variable list.

## Quality gates
Lint, typecheck, unit tests, API integration tests against a real Postgres, dependency audit, secret scan. All run in GitHub Actions on every pull request.
