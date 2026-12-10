# Security design

No system is fully secure. This lists the threats we plan for and how we check each control.

## Protect
Guest personal data, WiFi tokens, router credentials, staff accounts, call privacy, audit and session logs.

## Threats and controls
| # | Threat | Control | Test |
|---|---|---|---|
| T1 | Guessing tokens or codes | Random 8 characters from 31 symbols, expiry, single use code, 5 tries per 15 minutes on server. Test how the router limits hotspot tries | Script wrong codes, expect 429 |
| T2 | Token shared with others | Device limit (shared users) | Third device rejected |
| T3 | Past guest keeps access | Disable user, remove sessions and cookies, no cookie or MAC cookie login, reconcile job | Check out while streaming |
| T4 | MAC spoofing of a logged in device | Hotspot weakness that cannot be fully removed. WPA2 or WPA3 on the guest SSID, short stays, session log | Document as residual risk |
| T5 | Guest attacks other guests | AP client isolation and bridge isolation | Ping between two phones fails |
| T6 | Guest reaches router, database, staff PC | VLANs, firewall default drop, router services limited to server address | Port scan from guest network |
| T7 | Fake WiFi with same name (evil twin) | HTTPS login page with real certificate, print the exact SSID and login address on the slip | Residual risk, tell staff |
| T8 | Traffic sniffing | HTTPS and WSS everywhere, WebRTC encryption | Capture shows no readable secrets |
| T9 | Staff password attack | Argon2id, lockout, TOTP for admin, secure HttpOnly SameSite=Strict cookie, Origin check, 30 minute idle timeout | Brute force test |
| T10 | Guest reads another booking (IDOR) | Identity comes only from the session | Change ids in requests, expect 403 or 404 |
| T11 | Fake or hijacked calls | Socket authentication, server picks the peer, one active call per room | Send events for another call |
| T12 | TURN server abused as a proxy | Time limited TURN credentials, deny peers except the server itself, rate and user quotas | Try relaying to router address, expect refusal |
| T13 | SQL, script or command injection | Zod, ORM, React escaping, content security policy | Inject in guest name |
| T14 | Router account stolen | Dedicated least privilege user, allowed only from server, secret outside Git | Login from other address fails |
| T15 | Stolen or modified APK | No secrets in APK, server enforces everything, signed release, publish SHA 256 | Decompile and search |
| T16 | Server stolen or database leaked | Disk encryption if possible, token encryption key kept outside database, encrypted backups, minimum data | Inspect a dump |
| T17 | Power cut or crash during checkout | Revocation jobs stored in database, UPS, auto restart | Kill server mid checkout |
| T18 | Vulnerable packages | Lockfile, dependency audit, secret scan in CI | CI fails on high severity |
| T19 | Stay link forwarded or wrong number typed | Code is single use and expires, reception confirms the number before sending, reissue cancels the old code | Open a used link on a second phone, expect refusal |
| T20 | Fake APK sent by a scammer | One official download address, signed APK, tell guests the lodge number that sends links | Show the address on the printed slip |

## Privacy and law (India)
Not legal advice. Confirm with the lodge owner and its internet provider.
* CERT-In directions of April 2022 ask for 180 days of logs. A vendor guide suggests hotels may need one year or more through provider terms: https://xceedwifi.com/public-wifi-compliance-india
* Digital Personal Data Protection Act and Rules: collect only what is needed, show a short notice at check in, delete when no longer required.
* Keep logs in India. Keep retention a setting, not a fixed number.
* Do not record calls. Do not store Aadhaar or ID scans in version 1.

## Before demo
Run the whole test column on the real router and write pass or fail with evidence. Only scan or attack networks you own or have written permission to test.
