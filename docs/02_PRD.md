# Product Requirements Document

## Problem
Lodges share one WiFi password, so past guests keep access and nobody knows who is connected. Room to reception calling needs wired phones or staff phone numbers.

## Users
| User | Needs |
|---|---|
| Receptionist | Check a guest in within one minute, answer calls, check out with confidence |
| Guest | Get online and call reception without training |
| Owner / admin | Manage staff and rooms, see history, trust the records |

## Version 1 scope
| ID | Requirement | Priority |
|---|---|---|
| F1 | Staff login with roles: admin, receptionist | Must |
| F2 | Room setup (admin) | Must |
| F3 | Check in: guest name, phone, room, checkout time, device limit | Must |
| F4 | Generate WiFi token and app activation code, show as QR and printable slip | Must |
| F5 | Router creates the hotspot user | Must |
| F6 | Guest app activation, home screen with room, validity, WiFi token | Must |
| F7 | Guest calls reception. Reception accepts, declines, ends. Missed call list | Must |
| F8 | Extend stay | Must |
| F9 | Checkout and auto expiry revoke WiFi, app and calls | Must |
| F10 | Dashboard shows revocation status and router health | Must |
| F11 | Audit log and network session log | Must |
| F12 | Admin two factor login (TOTP) | Should |
| F13 | Reception calls a room | Later |
| F14 | Reception sends the stay link, WiFi token and short steps to the guest on WhatsApp | Must |
| F15 | The link downloads the APK, or opens the app if already installed | Must |
| F16 | After checkout the app shows only the thank you screen and gives no access | Must |

## WhatsApp link journey (from Magvig)
1. Reception checks in the guest and presses "Send on WhatsApp".
2. Guest taps the link. A download page opens with a Download button.
3. Guest downloads and installs the APK, approving Android's prompts.
4. Guest joins lodge WiFi with the token, then taps the same link again. The app opens and activates.
5. After checkout, tapping the link or opening the app shows: "Thank you for visiting. To use this app again, please visit us again."
6. On the next stay a new link activates the same app.

Android does not allow a link to install an APK silently. The guest must tap Download and Install.
Magvig's wording also mentions other hotels. Version 1 serves one lodge only. Confirm whether more are expected.

## Not in version 1
Online booking, payments, billing, multiple lodges, iPhone app, calls over mobile data, call recording, storing ID proof or Aadhaar.

## Acceptance criteria
* F3 and F4: a new check in produces a working token in under 60 seconds.
* F7: ringing starts at reception within 3 seconds, both sides hear each other, with internet unplugged.
* F9: within 60 seconds of checkout the guest loses internet, cannot log in again, and cannot call.
* F16: after checkout there is no WiFi token, call button or booking detail on screen, and the server rejects the old session.
* F10: if the router is unreachable, the booking shows "Revocation pending", never "Checked out".

## Non functional
Works for 50 rooms and 150 devices. Recovers after power cut without manual database repair. Daily backup. Dashboard usable on a 1366x768 screen. Android 9 or newer (confirm Capacitor's current minimum).

## Edge cases to handle
Room already occupied. Checkout time in the past. Guest changes phone (reissue code). Extra device. Reception offline or busy. Call in progress at checkout. Server restart during revocation. Router replaced or reset.
