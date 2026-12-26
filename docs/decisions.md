# Decisions

The owner's decisions that bind work in this repo. Agents read this file before a ticket and stop when a task conflicts with an accepted entry.

Status is one of:

- **accepted**: binding. Change it only through a new entry that supersedes it.
- **proposed**: context, waiting for the owner. Don't build on it without asking.
- **superseded**: history; points to the entry that replaced it.

Add new entries at the top, with the next number. Link the issues an entry changes and update their acceptance criteria in the same PR. Open security findings never go here: the repo is public, so they go into a private GitHub security advisory.

## Working with two developers (December 2026)

| # | Date | Decision | Status | Issues |
|---|---|---|---|---|
| 20 | 2026-12-26 | No written agreement between the owner and the second developer. | accepted | |
| 19 | 2026-12-26 | No trial period: the developer starts at full limits (two sessions per person, PRs under ~300 lines) as soon as PR #152 merges and the invite is sent. | accepted | |
| 18 | 2026-12-26 | The developer uses their own Claude Pro plan; no Team plan, so no managed settings. Logins and tokens are never shared between people (Anthropic's terms forbid it). | accepted | |
| 17 | 2026-12-26 | Claude PR review keeps the owner's `CLAUDE_CODE_OAUTH_TOKEN`, stored only as a secret of the `claude-review` GitHub environment, which needs the owner's approval for each run. Repo secrets are readable by any collaborator with Write, so the token is never a repo secret. | accepted | |
| 16 | 2026-12-26 | The developer is a collaborator with Write and works in local Claude Code sessions only. | accepted | |
| 15 | 2026-12-26 | Every developer issue starts with a draft PR of failing tests labelled `needs-test-review`; the owner approves before implementation. | accepted | |
| 14 | 2026-12-26 | The first attempt at a bug belongs to whoever is driving the session. | accepted | |
| 13 | 2026-12-26 | Every session ends with a `/handoff` comment on its issue. | accepted | |
| 12 | 2026-12-26 | Decisions and lessons go into this repo first (this file and AGENTS.md); a weekly Claude check opens a PR for anything only in the owner's project notes. Claude Code auto memory is off. | accepted | |
| 11 | 2026-12-26 | The repo stays public; sensitive notes stay out of it. | accepted | |

## Product and scope

| # | Date | Decision | Status | Issues |
|---|---|---|---|---|
| 10 | 2026-10-24 | v1 task types are GPS, photo, video and quiz only. QR, sponsored, checkpoint and wildcard tasks, paid hints, inventory and Stripe types are out until a spec brings them back. | accepted | #143 |
| 9 | 2026-10-24 | Photo and video tasks score at once; an organiser can reject later, which takes the points off and reopens the task for a new try. Re-approving gives back what the submission first earned, once. | accepted | #87, #142 |
| 8 | 2026-10-24 | No hard GPS block: the server stores position and accuracy, and the review queue flags far-away submissions. | accepted | #87 |
| 7 | 2026-10-24 | Quizzes are checked only on the server. Typos: no edits forgiven up to 4 characters, 1 up to 8, 2 above (a swapped pair counts as one). Numbers compare as numbers with optional `quizTolerance` (default 0); multiple choice is exact. 3 wrong answers per team and task, then `resource-exhausted`. | accepted | #85 |
| 6 | 2026-10-24 | Leaderboard is live; an organiser can freeze it (entries stop, unfreeze rebuilds from team scores). | accepted | #88, #90 |
| 5 | 2026-10-24 | Retention: photos and videos 30 days after the event ends, member names, emails and consent 90 days, then only team names and scores. Player accounts are deleted at 90 days. | accepted | #100 |
| 4 | 2026-10-24 | Team size limit is `events.maxTeamSize`, default 6. Many players per team; random team codes with QR links; only an organiser moves a player between teams. | accepted | #86 |
| 3 | 2026-10-24 | Players join anonymously through the `joinTeam` function, with an optional email link to come back (linked only when the link is opened on the same phone). The team id is on the login token. | accepted | #35, #38 |
| 2 | 2026-10-24 | Organisers sign in by email link. Owner and organiser have the same content rights; only tenant branding is owner-only. Helper invites (E3) are not in v1; roles are granted with the grant script, which needs `--role` and a verified email. | accepted | #82 |
| 1 | 2026-10-24 | Organisers write events, tasks and team names through tenant-scoped rules; anything with an invariant (codes, scoring, reviews, roles, event state) goes through Cloud Functions. Only `submitTask` creates submissions. | accepted | #83, #84 |

## Organiser screens (December 2026)

| # | Date | Decision | Status | Issues |
|---|---|---|---|---|
| O6 | 2026-12-12 | Design defaults drawn without the owner's answer: hint costs 20 pts; task radius 25 to 300 m, default 40 m; Photon geocoder for address search; tasks can move after the start; pausing adds paused time to the end. | proposed | #84, #88 |
| O5 | 2026-12-19 | `/organiser` is its own lazy app, routed before the player gate; one session per browser; organiser state and the review outbox are keyed by uid and cleared or flushed on logout. | proposed | #82, #87 |
| O4 | 2026-12-12 | Adding teams: a number stepper plus optional names; given names override, the rest are generated and can be renamed. | accepted | #86 |
| O3 | 2026-12-12 | Teams join before the event; the event opens itself at its set start time (Scheduled state). | accepted | #83, #88 |
| O2 | 2026-12-12 | Team code screen shows the QR first and the link second. Video review is tap to play, not autoplay. | accepted | #86, #87 |
| O1 | 2026-12-12 | Organiser views are mobile-first (most use is on a phone), with a two-pane layout from 1280 px. Design: the organiser views canvas. | accepted | #82 to #88 |

## Design

| # | Date | Decision | Status | Issues |
|---|---|---|---|---|
| D3 | 2026-12-23 | Player frames on the Screens v2 board (design system v3) are the reference for screen work, but the owner hasn't approved them frame by frame. Ask before treating a frame as final. | proposed | #30 to #38 |
| D2 | 2026-10-23 | Style direction "Blend": soft rounded corners, the primary button is the only gradient (magenta only), glass only on the header, floating nav, sheets, map and camera. No magenta-to-cyan gradients, no blur on every card. Rules and tokens are in the `ui` skill. | accepted | |
| D1 | 2026-10-12 | Colour meaning: magenta only for the main action and selection, cyan for progress, volt for points, amber for fixable problems, flare for danger. Points are written "pts". | accepted | |

## Platform and operations

| # | Date | Decision | Status | Issues |
|---|---|---|---|---|
| P6 | 2026-12-12 | Legal texts and `CONSENT_VERSION` change only after the owner's legal sign-off, before the first deploy. Urban Rally is the processor, the organiser the controller. | accepted | #101 |
| P5 | 2026-12-05 | App Check: on in staging, off in production until a week of metrics, never in the emulator. Errors go to Sentry (web) and a log-based alert (functions); console breadcrumbs are dropped. | accepted | #95, #96 |
| P4 | 2026-10-24 | Production is a new Firebase project (`urban-rally-prod`, `europe-west3`); `urban-rally-539bd` is staging and never holds real users. CI deploys: staging from `main`, production on a tag with the owner's approval, through Workload Identity Federation. | accepted | #92, #93 |
| P3 | 2026-12-05 | App updates show a toast with Later and Update, so nothing reloads mid-task. Task URLs are `/tasks/:id` everywhere. | accepted | #146 |
| P2 | 2026-10-24 | Emulators, seed and the app in emulator mode use project `demo-urban-rally`, which can never reach real Firebase. | accepted | |
| P1 | 2026-10-24 | Approved dependencies: `firebase-functions`, `react-router` (7.x), `vite-plugin-pwa`, `qrcode`, `@sentry/react`. Anything else needs the owner's yes. The `unpublished` branch is deleted once the organiser screens are ported. | accepted | |
