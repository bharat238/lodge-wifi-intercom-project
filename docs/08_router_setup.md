# Router and server setup

Try on a test router, never first on the live lodge router. Export a backup before changes. Syntax differs between RouterOS versions, so check each command against https://manual.mikrotik.com/ . These commands have not been run on hardware.

## 1. Basics
Update RouterOS 7, set a strong admin password, create VLANs 10, 20, 30 (docs/04), set NTP, enable HotSpot on the guest VLAN with the setup wizard (`/ip hotspot setup`).

## 2. Hotspot
```
/ip hotspot profile set [find name=lodge] login-by=https dns-name=login.YOURDOMAIN ssl-certificate=YOURCERT
/ip hotspot user profile add name=guest2 shared-users=2 add-mac-cookie=no
```
`login-by=https` leaves out cookie and mac-cookie login. For a different device limit, create one profile per limit.

## 3. Let guests reach the server before login
```
/ip hotspot walled-garden ip add action=accept dst-address=10.30.0.10 protocol=tcp dst-port=443
/ip hotspot walled-garden ip add action=accept dst-address=10.30.0.10 protocol=udp dst-port=3478
```
This lets the guest download the APK and call reception with no internet.

## 4. API user for our server
```
/user group add name=lodge-api policy=read,write,rest-api
/user add name=lodgeapi group=lodge-api address=10.30.0.10/32 password=LONG-RANDOM
/ip service set www disabled=yes
/ip service set www-ssl certificate=ROUTERCERT address=10.30.0.10/32 disabled=no
```
Keep your own admin access from the management side before restricting anything. Disable unused services (telnet, ftp, api).

REST paths used: `/rest/ip/hotspot/user`, `/rest/ip/hotspot/active`, `/rest/ip/hotspot/cookie`. In MikroTik REST, PUT creates, PATCH updates, DELETE removes.

## 5. Backup expiry on the router
Along with the server job, add a router scheduler entry per user that disables it at checkout time, and remove the entry on checkout. Test this after a router reboot.

## 6. Server
Linux mini PC with static address 10.30.0.10, Docker, firewall allowing only 443, 3478 and admin SSH from staff side. Run `docker compose up -d`. Daily database backup to a second disk. Practise one restore.
