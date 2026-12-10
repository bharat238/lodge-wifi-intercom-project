# Architecture

## System
```mermaid
flowchart LR
  G[Guest Android app] -->|HTTPS and WSS| C[Caddy]
  D[Reception dashboard] -->|HTTPS and WSS| C
  C --> S[Fastify server]
  S --> DB[(PostgreSQL)]
  S -->|REST over HTTPS| R[MikroTik router]
  G <-->|encrypted audio| T[coturn]
  D <-->|encrypted audio| T
  R -. hotspot control .- G
```

## Network plan
| Network | Example | Who | Allowed to reach |
|---|---|---|---|
| VLAN 20 guest | 10.20.0.0/24 | Guest phones | Internet after token login. Server on 443 and TURN ports only |
| VLAN 10 staff | 10.10.0.0/24 | Reception PC | Server 443 and TURN, internet |
| VLAN 30 server | 10.30.0.0/24 | Mini PC | Router HTTPS API |

Guests cannot reach each other, the staff network, the router admin pages or the database.

## Review of your reference flowchart
Good base. Fix these before building:
1. One "Valid credentials?" box mixes two checks. The router checks the WiFi token. The server checks the app code.
2. "Access denied" loops back with no limit. Add attempt limits.
3. "Expired? No" loops to "Grant access". Expiry is an event from a timer or the checkout button, not a repeated question.
4. No stay extension.
5. No path for router failure at revocation.
6. A call in progress at checkout must be ended.

## Corrected flow
```mermaid
flowchart TD
  A([Check in]) --> B[Create booking]
  B --> C[Create WiFi token and app code]
  C --> D{Router confirmed?}
  D -- No --> E[Show error and retry]
  E --> D
  D -- Yes --> F[Give QR slip to guest]
  F --> W[Guest joins WiFi and enters token]
  W --> V{Router accepts token?}
  V -- No --> X[Deny, limit attempts]
  V -- Yes --> I[Internet access]
  F --> P[Guest enters app code]
  P --> Q{Server accepts code?}
  Q -- No --> X
  Q -- Yes --> H[App home and calling]
  I --> Z([Checkout button or expiry timer])
  H --> Z
  Z --> K[Block app and end calls]
  K --> L[Disable user, remove sessions and cookies]
  L --> M{Router state verified?}
  M -- No --> N[Revocation pending, alert and retry]
  N --> L
  M -- Yes --> O([Checked out])
```

## Booking states
```mermaid
stateDiagram-v2
  [*] --> provisioning
  provisioning --> active: router confirmed
  provisioning --> cancelled: staff cancels
  active --> active: extend
  active --> revoking: checkout or expiry
  revoking --> closed: router verified
```

## Call sequence
```mermaid
sequenceDiagram
  participant G as Guest app
  participant S as Server
  participant R as Reception
  G->>S: call:request
  S->>S: check session and booking
  S->>R: call:incoming (room from database)
  R->>S: call:accept
  S->>G: call:accepted + short lived TURN login
  S->>R: short lived TURN login
  G->>S: webrtc:offer and ice
  S->>R: forward to the one matched peer
  R->>S: webrtc:answer and ice
  S->>G: forward
  Note over G,R: Audio flows through coturn, encrypted
  R->>S: call:end
  S->>G: call:ended
```
Ring timeout 30 seconds. One active call per room. Reception busy returns "busy".
