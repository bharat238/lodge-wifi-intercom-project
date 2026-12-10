# Project rules for coding agents

## Project
LodgeLink: booking linked WiFi tokens on a MikroTik hotspot, an Android guest app that calls reception over WebRTC, and a reception web dashboard. Runs on a local server inside the lodge and must work without internet.

Read before coding: docs/02_PRD.md, docs/03_TRD.md, and the doc named in the task.

## Stack (do not change without asking)
pnpm monorepo, TypeScript strict. Server: Node.js LTS, Fastify, Socket.IO, Zod, Drizzle ORM, PostgreSQL. Web: React, Vite, Tailwind. Android: same React stack inside Capacitor. Voice: WebRTC with coturn. Proxy: Caddy. Deploy: Docker Compose.

Layout: apps/server, apps/dashboard, apps/guest, packages/shared, infra/, docs/.

## How to work
1. Do only the feature asked. No extra features.
2. First reply with a short plan and the files you will touch. Then code.
3. Write tests with the feature. Run lint, typecheck and tests. Report real results, including failures.
4. Use current stable library versions, check their official docs, commit the lockfile. Ask before adding a dependency.
5. Never say something works if you did not run it.

## Security rules (mandatory)
* Validate every request body, query, param and socket event with Zod on the server.
* Check authentication, role and booking ownership on the server for every protected action. Never trust a room number or booking id sent by the guest app.
* No secrets in code, logs, Git or client bundles. Use environment variables and keep .env.example updated.
* Staff passwords: Argon2id. Session and activation tokens: random, stored only as hashes.
* WiFi tokens: encrypted at rest with AES 256 GCM. Generate with a cryptographically secure random source.
* Parameterised queries only. No string built SQL or router commands from user input.
* Never disable TLS certificate checks, including for the router.
* All router access goes through the RouterGateway interface in the server.
* Revocation is reported as done only after the router state is read back and confirmed.

## UI rules
Follow docs/06_ui_ux.md. Every screen needs loading, empty, error and offline states. No placeholder text, fake data, emoji icons or decorative gradients.
