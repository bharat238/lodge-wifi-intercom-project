# Deployment and hosting
"Hosting" here means a mini PC or laptop inside the lodge running Linux and Docker. Only the APK download page is hosted publicly.

These files are starting points. They have not been run. Prompt P27 turns them into tested ones.

## compose.yaml
```yaml
services:
  db:
    image: postgres:17   # use the current supported major
    environment:
      POSTGRES_PASSWORD: ${DB_ADMIN_PASSWORD}
      POSTGRES_DB: lodgelink
    volumes: ["dbdata:/var/lib/postgresql/data"]   # check the image docs: the path differs in newer majors
    healthcheck: {test: ["CMD-SHELL","pg_isready -U postgres"], interval: 10s}
    restart: unless-stopped
  server:
    build: ..
    env_file: .env
    depends_on: {db: {condition: service_healthy}}
    restart: unless-stopped
  caddy:
    image: caddy:2
    ports: ["443:443"]
    volumes: ["./Caddyfile:/etc/caddy/Caddyfile","./certs:/certs:ro","../apps/dashboard/dist:/srv:ro"]
    restart: unless-stopped
  turn:
    image: coturn/coturn   # pin the latest patched tag
    network_mode: host
    volumes: ["./turnserver.conf:/etc/coturn/turnserver.conf:ro"]
    restart: unless-stopped
volumes: {dbdata: {}}
```
## Caddyfile
```text
lodge.YOURDOMAIN {
  tls /certs/fullchain.pem /certs/privkey.pem
  handle /api/* { reverse_proxy server:3000 }
  handle /socket.io/* { reverse_proxy server:3000 }
  handle { root * /srv
           try_files {path} /index.html
           file_server }
}
```
Get the certificate with a DNS challenge. Caddy can do this itself only if built with your DNS provider's plugin.

## turnserver.conf
```text
listening-port=3478
listening-ip=10.30.0.10
relay-ip=10.30.0.10
realm=lodge.YOURDOMAIN
use-auth-secret
static-auth-secret=CHANGE_ME
fingerprint
no-multicast-peers
no-cli
denied-peer-ip=0.0.0.0-255.255.255.255
allowed-peer-ip=10.30.0.10
denied-peer-ip=::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
user-quota=4
total-quota=100
```
coturn had access list bypass bugs in 2026, for example [CVE-2026-27624](https://nvd.nist.gov/vuln/detail/CVE-2026-27624). Use the latest release, follow the [hardening guide](https://enablesecurity.com/blog/coturn-security-configuration-guide/) and run test C7.

## backup.sh
```bash
#!/usr/bin/env bash
set -euo pipefail
out=/backup/lodgelink-$(date +%F).dump.gpg
docker compose exec -T db pg_dump -U postgres -Fc lodgelink |
  gpg --batch --symmetric --passphrase-file /root/backup.key -o "$out"
find /backup -name '*.dump.gpg' -mtime +14 -delete
```
Keep a copy on a second disk and keep the key separately.

## Release steps
Tag → backup → pull → `docker compose up -d --build` → migrate → smoke test → if broken, return to previous tag and restore if the database changed.

## Monitor and maintain
Daily: backup exists, no pending revocations. Weekly: disk space, updates. Monthly: restore drill, certificate expiry.
