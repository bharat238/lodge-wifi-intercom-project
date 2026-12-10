# Team guide (3 members)
Write your names here.

## Roles
| | Member 1: ________ (lead) | Member 2: ________ | Member 3: ________ |
|---|---|---|---|
| Role title | Backend and Database Developer, Team Lead | Web Dashboard and Network Developer | Android App and Intercom Developer |
| Owns folders | apps/server, packages/shared | apps/dashboard, router code in apps/server/src/router, router notes in infra | apps/guest, call code in apps/server/src/calls, coturn config in infra |
| Builds | Setup, database, login, booking, checkout, expiry, guest activation API | Reception screens, WhatsApp button, MikroTik router | Guest app, calling, APK download link, thank you screen |
| Learns | API design, database, authentication | React UI, networking, hotspot, firewall | Capacitor, WebRTC, APK signing |
| Security part | Passwords, sessions, access checks | Router and network isolation tests | Call permissions, TURN, APK checks |

## Setup (each member, once)
1. Member 1 adds the other two as collaborators: GitHub repo, Settings, Collaborators.
2. Install Git, Node.js LTS, Docker Desktop, Antigravity. Run `npm install -g pnpm`. Member 3 also installs Android Studio.
3. Clone the repo and open that folder in Antigravity.
4. Run the understanding prompt below before any task.

### Understanding prompt (everyone)
```text
Read AGENTS.md, README.md and every file in docs/. Do not write code.
I am Member <number> in docs/10_team_guide.md.
Explain in simple English: what we build, the parts, how check in, calling
and checkout work, my folders and tasks, what I depend on from others,
and the security rules I must follow. Then ask me 3 questions to check
that I understood.
```

## Git routine (every task)
```bash
git checkout main
git pull
git checkout -b yourname/task-name
# work with the agent, test it yourself
git add .
git commit -m "Short description"
git push -u origin yourname/task-name
```
Open a pull request. A different member reads it and merges. Never push straight to main after setup. Never edit another member's folder without telling them. Changes to packages/shared are announced in the group.

## Task order
The dated plan for each member is in the team vault. Prompt texts are in 09_build_guide.md.
Member 1: P01 to P04, P07, P08, P10, P12, P24 to P28, P31.
Member 2: P05, P06, P09, P11, P19, P20, P22.
Member 3: P13 to P18, P21, P23, P30.
Everyone: P00, P29.
Members 2 and 3 start coding after P01 is merged; P02 gives them shared types.

## Using the agent well
* One task per prompt. Read the plan before saying go.
* Ask "explain this file to me" until you can explain it yourself.
* Run the app yourself. Do not trust "it works".
* Never give the agent real passwords or guest data.
* After each task, write 3 lines in your own words: what I built, one problem, how I fixed it. This becomes your internship report.

## Saturday report: each member says
"My role is ______. This week I completed ______. I am working on ______. My difficulty is ______."
Be open that you use AI coding agents and that you review and test the output.

## Likely questions
| Question | Short answer |
|---|---|
| How is WiFi blocked after checkout? | Server disables the guest's user on the router, removes sessions, then confirms |
| What if internet goes down? | Calls and check in still work, server is inside the lodge |
| How does calling work? | Server rings the other side, WebRTC carries encrypted audio |
| Why not normal phone calls? | No numbers shared, no call charges |
| Does the link install the app automatically? | No. Android needs the guest to tap Download and Install |
| What if the router is off at checkout? | Shows pending, retries, alerts staff |
| Which database and why? | PostgreSQL, bookings and rooms are related data |
| What about security? | Role checks on server, hashed passwords, HTTPS, separated guest network, rate limits |
| Does something like this exist? | Yes, larger products. Ours is a focused self hosted system for a small lodge |

For features not built yet, answer "this is our design", not "it does".
