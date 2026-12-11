# LodgeLink: build kit
Lodge WiFi token system with digital intercom. (LodgeLink is a working name. Rename if you like.)

## Read in this order
| File | What it gives |
|---|---|
| docs/01_existing_systems.md | What already exists and what we build differently |
| docs/02_PRD.md | Product requirements |
| docs/03_TRD.md | Technical requirements and stack |
| docs/04_architecture.md | Diagrams, network, flows, corrected flowchart |
| docs/05_database_api.md | Tables, endpoints, events |
| docs/06_ui_ux.md | Design system and screens |
| docs/07_security.md | Threats, controls, security tests |
| docs/08_router_setup.md | MikroTik and server setup |
| docs/09_build_guide.md | Four week plan and one prompt per feature |

## Step 0: before any code
Ask Magvig:
1. Exact router model and RouterOS version at the lodge. (REST API needs RouterOS 7.1 or newer.)
2. Can we borrow that router, or a similar one, for development?
3. Number of rooms, devices allowed per room, number of reception counters.
4. Is there an existing intercom or PBX?
5. Is there a PC or mini PC that stays on at the lodge?
6. Can the lodge or Magvig provide a domain name (needed for trusted HTTPS)?
7. Who is the lodge's internet provider, and what WiFi log rules does it require?
8. What will you check at the end to call the project complete?

## Using the kit in your tools
Put these files at the root of one Git repository and open that folder.

| Tool | Rules file it uses | What to do |
|---|---|---|
| Google Antigravity | AGENTS.md | Open folder, start with prompt 1 |
| VS Code agent | AGENTS.md | Same. Use agent mode |
| Devin Desktop IDE | AGENTS.md | Same. It is loaded automatically |
| Trae | .trae/rules/project_rules.md | Open Settings, Rules, and confirm it is picked up |
| Claude Code | CLAUDE.md (imports AGENTS.md) | Needs a paid Claude plan. Not in Free |

Tool behaviour changes often. In a new tool, first ask: "Which project rules did you load?"

## Working rules for the team
* One tool edits one branch at a time. Never let two agents change the same files.
* One prompt, one feature, one pull request.
* Another teammate reads the diff before merging.
* Never paste real passwords, router credentials or guest data into any AI tool.

## Run locally

Prerequisites: Node.js 24 LTS, pnpm 11+, and Docker (with Compose v2).

1. Copy `.env.example` to `.env` and fill in your local values:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL and wait until it is healthy:
   ```bash
   docker compose --env-file .env -f infra/docker-compose.yml up -d --wait
   ```
3. Install dependencies:
   ```bash
   pnpm install --frozen-lockfile
   ```
4. Apply database migrations and seed initial rooms:
   ```bash
   pnpm --filter @lodgelink/server db:migrate
   pnpm --filter @lodgelink/server db:seed
   ```
5. Run all apps in development mode (server on `:3000`, dashboard on `:5173`, guest on `:5174`):
   ```bash
   pnpm dev
   ```
6. Verify checks before pushing:
   ```bash
   pnpm lint
   pnpm format:check
   pnpm typecheck
   pnpm test
   pnpm build
   ```
