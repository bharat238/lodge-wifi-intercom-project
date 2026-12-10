# Technical Requirements Document

## Stack and reasons
| Layer | Choice | Reason |
|---|---|---|
| Language | TypeScript everywhere | One language for the whole team, shared types |
| Server | Fastify, Socket.IO, Zod | Small, fast, schema validation |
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
`createUser, updateExpiry, disableUser, listActive(user), removeActive, removeCookies, removeUser, health`
Two implementations: `FakeRouter` (in memory, for development and tests) and `MikroTikRouter`. Every method must be safe to run twice.

## Jobs
| Job | Every | Does |
|---|---|---|
| expiry | 30 s | Finds bookings past checkout and starts revocation |
| revocation worker | 10 s | Runs pending router steps, retries with backoff, alerts staff after 3 failures, keeps retrying |
| reconcile | 5 min | Compares router users with the database, removes unknown or expired `lg_` users |
| session sync | 1 min | Copies active hotspot sessions into the session log |
| cleanup | daily | Deletes data past retention |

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
DATABASE_URL, APP_ORIGIN, TOKEN_ENC_KEY, SESSION_SECRET, ROUTER_MODE (fake or mikrotik), ROUTER_URL, ROUTER_USER, ROUTER_PASSWORD, ROUTER_CA_PATH, TURN_SECRET, TURN_URL, LOG_RETENTION_DAYS.

## Quality gates
Lint, typecheck, unit tests, API integration tests against a real Postgres, dependency audit, secret scan. All run in GitHub Actions on every pull request.
