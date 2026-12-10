# UI and UX design

## Principles
Receptionist is busy: the main action is always one click away. Guest is new: one clear button per screen. Status is shown with words and colour, never colour alone.

## Tokens
| Token | Value |
|---|---|
| ink | #17202A |
| muted | #5D6975 |
| background | #F5F6F4 |
| surface | #FFFFFF |
| border | #D9DEDA |
| primary | #155E63 |
| success | #23724A |
| warning | #8A5A00 |
| danger | #A8322D |

Font: Source Sans 3, bundled in the app (no internet fonts). Tokens and codes in a monospace font, grouped: `7KQ4 M9TX`.
Sizes 14, 16, 20, 28. Spacing steps of 4. Radius 6. Touch targets at least 48 dp. Text contrast at least 4.5:1. Icons from one set (Lucide).

## Dashboard
Left menu: Rooms, Calls, History, Admin.
```
+---------+------------------------------------------------+
| Rooms   | Rooms                    Router: Online        |
| Calls   | [ New check in ]                               |
| History |------------------------------------------------|
| Admin   | Room  Guest     Checkout      Devices  Status  |
|         | 101   A. Naik   10 Dec 11:00  2/2      Active  |
|         | 102   Free                              Vacant |
|         | 103   R. Shet   today 11:00   0/2      Pending |
+---------+------------------------------------------------+
```
* **New check in:** one form, defaults to checkout next day 11:00. Result screen shows token, code, QR, Print.
* **Booking detail:** devices, calls, Extend, Reissue code, Check out (asks to confirm, shows each revocation step).
* **Incoming call:** full width bar over any screen with room number in large text, Accept, Decline, ringtone. Dashboard asks for sound and microphone permission at login.
* **Revocation failed:** persistent red banner until resolved.

## Guest app
```
 Activation          Home                 In call
 ------------        ----------------     --------------
 Welcome             Room 101             Reception
 Enter your code     Valid till           Connected 00:42
 [ ____ ____ ]       10 Dec, 11:00
 [ Scan QR ]         WiFi token           [Mute] [Speaker]
 [ Continue ]        7KQ4 M9TX  [Copy]
                     [ Call reception ]   [ End call ]
```
**Stay ended screen** (only content, no menu):
```
 Thank you for visiting
 Your stay has ended.
 To use this app again,
 please visit us again.
```
**Booking screen on dashboard:** "Send on WhatsApp" button with a preview of the message.

States: ringing, connecting, declined, busy, no answer, not on lodge WiFi ("Connect to the lodge WiFi to call"), microphone denied (with button to settings), stay ended.

## Words
Say "Check out", "WiFi token", "Call reception". Error messages say what happened and what to do next.

## Avoid
Gradient hero areas, glass effects, emoji as icons, dashboards full of meaningless charts, fake sample numbers, spinners with no timeout.
