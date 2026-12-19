# Urban Rally roadmap

Status as of **19 December 2026**. This is the one place that says what is built, what is in review and what comes next. Agents: read it before planning work, and update the status of a row in the same PR that changes it. GitHub issues and PRs are the source of truth when they disagree with this file.

Legend: **Done** = merged to `main`. **Review** = open PR. **Planned** = issue exists, no PR. **Not ticketed** = designed or decided, no issue yet. **Blocked** = waits on the named item.

## Goal and what v1 means

Rework the architecture of the old prototype and ship a market-ready v1: student organisations run a city scavenger hunt, teams join with a code or QR, follow a map and complete GPS, photo, video and quiz tasks, organisers set up the event, review submissions and run the live day.

v1 is reached when all of these are true:

1. A player can join, play every task type and see their score, with all scoring on the server. (Done, Stage 2)
2. An organiser can sign in, create an event, tasks and teams, review photos and videos, and pause, end or freeze the event. (Functions in review, screens not built)
3. Players see a live leaderboard and an end-of-event results screen. (Planned, G1-G3)
4. Staging and production projects exist, CI deploys with approval, App Check, monitoring and backups are on. (In review, H1-H6, needs console setup)
5. Retention, delete-my-data and the legal texts are in place and signed off. (Partly in review, 4 high legal gaps open)
6. E2E journeys, accessibility and a full event rehearsal on staging pass. (Smoke E2E in review, rest planned)

## Architecture

### On `main` today

- **Client**: React 19, Vite 7, TypeScript, Tailwind 4 (`@theme` tokens, Night and Daylight themes, style direction "E · Blend"), Zustand, Leaflet with CARTO tiles (dark at night), React Router 7 screen URLs, `vite-plugin-pwa` with an update prompt. Self-hosted fonts (Oxanium, Atkinson Hyperlegible, JetBrains Mono).
- **Auth**: anonymous first. `useAuthSession` drives the join screen from Firebase auth state. Optional email sign-in link links to the same account (`linkWithCredential`). Team membership lives in the `teamId` and `eventId` custom claims.
- **Cloud Functions** (`functions/`, own CommonJS package, compiles `../shared`): `joinTeam` (code check, one team per event, claims), `leaveTeam`, `addEmail` (verified email only), `submitTask` (server scoring in one transaction, 3 quiz tries per task), `ping`.
- **Shared code** (`shared/`): one schema with Firestore converters, quiz answer checking, join codes, consent version.
- **Data**: `events`, `tasks` (with `unlockAt`), `teams/{id}/members/{uid}`, private quiz answers outside the task doc, `quizAttempts`, `submissions` (client create denied). Spec: `docs/specs/data-model.md`.
- **Rules**: rules check team claims. Players read only unlocked tasks of their own event. Submitted media is write-once. Tests in `tests/rules/`.
- **Local dev**: emulators as project `demo-urban-rally`, `npm run seed:emulator` (random join codes, 2 events), works without `.env`.
- **Process gates**: `npm run check` in CI, CodeQL, PR gate job (template sections), ruleset requires resolved threads and merge into `main` only, Claude review when a PR is marked ready (needs the `CLAUDE_CODE_OAUTH_TOKEN` secret), head branches deleted on merge.

### Target for v1 (not on `main` yet)

- **Staff roles** in rules and a `grant-staff` script, organiser sign-in by email link (E1, E2).
- **Organiser functions**: `createTeams`, `regenerateTeamCode`, `moveMember`, `reviewSubmission`, `setEventState` (pause, end, freeze), leaderboard entries copied from team score (F4-F6).
- **Organiser screens** at `/organiser` routes inside the same PWA, mobile first, two panes from 1280px.
- **Retention**: scheduled job (media 30 days, member data 90 days), `deleteMyData`, `deletions/{uid}` log replayed nightly for 45 days (I3).
- **Environments**: `src/config/environment.ts`, new prod project `urban-rally-prod`, `urban-rally-539bd` becomes staging, deploy with Workload Identity Federation and prod approval, preview channel per PR, App Check (reCAPTCHA Enterprise), Sentry, managed backups (H1-H6).

## Milestones

### Stage 0 · Cleanup and safety · Done (Oct 2026)

| Item | PR | Status |
|---|---|---|
| Lock down Firestore and Storage rules, rules tests | #1 | Done |
| Agent files, hooks, gh rules, adopted agent setup | #2, #8, #9, #11 | Done |
| Type errors, old tests deleted, dead code and lint | #3, #4 | Done |
| `npm run check`, CI, CodeQL | #5 | Done |
| Docs archive, README, `main` ruleset file | #6 | Done |
| Seed scripts only write to the real project from a terminal | #12 | Done |
| UI skill, `ui-designer` and `ui-reviewer` agents | #10 | Done |

### Design · Done (Oct and Dec 2026)

Design system v2, screens v2 board (style E), organiser design (43 screens) and organiser build tickets. Links at the end.

### Screens v2 · Player UI port · Done (18 Dec 2026)

Issues #13-#39, PRs #40-#63 and #134.

| Item | Status |
|---|---|
| Copy, "pts", task type icons, readable legal texts (#40-#43) | Done |
| Tokens, fonts, core and feedback components, glass header and nav, bottom sheet (#44-#49) | Done |
| Task list, states, offline banner, toasts, markers, peek card, boot error (#50-#54) | Done |
| Task detail, distance, camera, viewfinder, upload states, video timer, quiz states, dark tiles, done without reload (#55-#63) | Done |
| Join in two screens with the code checked first (#35) | Planned. Was blocked on login decisions, now unblocked |
| Offer email sign-in after the first task (#38) | Planned. Unblocked by B4 |
| Offline upload queue (#39) | Closed, not planned |

Housekeeping: issues #18, #30-#34, #36 and #37 were delivered by #45 and #57-#63 but are still open because those PRs merged into a stack branch. Close them.

### Stage 2 · Architecture · Done except D3 (18 Dec 2026)

Issues #64-#80. Plan and decision log: Stage 2 plan doc.

| Ticket | What | PR | Status |
|---|---|---|---|
| A1 | Auth state drives the join screen | #103 | Done |
| A2 | Data model spec | #104 | Done |
| A3 | One shared schema with converters | #105 | Done |
| A4 | Functions package | #106 | Done |
| A5 | Emulator seed with random codes | #107 | Done |
| B1 | `joinTeam` callable and claims | #108 | Done |
| B2 | Rules check team claims | #109 | Done |
| B3 | Client joins through the function | #110 | Done |
| B4 | Email sign-in link, same account | #111 | Done |
| C1 | Quiz answers leave the task doc | #112 | Done |
| C2 | Shared quiz checker | #113 | Done |
| C3 | `submitTask` with server scoring | #114 | Done |
| C4 | Client submits through the function | #115 | Done |
| D1 | Load the event (map area, start time) | #117, #135 | Done (issue #77 still open, close it) |
| D2 | Screen URLs with React Router | #118 | Done (issue #78 still open, close it) |
| D3 | Split the big components | #79 | Planned, unblocked now that Screens v2 is merged |
| D4 | PWA with update prompt | #116 | Done |

Process gates from the D1/D2 incident: #136, #137, #139 Done.

Stage 2 follow-ups, all Planned:

- #140 member email server-only (security)
- #141 limit `joinTeam` per IP or with App Check (security)
- #142 let a team redo a rejected photo or video
- #143 narrow `TaskType`, drop legacy task fields
- #144 remove the one-tick join flash after reload
- #146 PWA update check on open phones, Lighthouse run
- #147 `submitTask` checks membership, not only the claim (security)
- #148 clean up anonymous accounts that never join
- #149 decide App Check enforcement on staging

### Stage 3 · v1 · In progress

Issues #81-#102.

**Organiser access and functions** (one stack, all Review, CI green):

| Ticket | What | PR | Status |
|---|---|---|---|
| E1 | Staff roles in rules, grant script | #119 | Review (base `main`) |
| F4 | Team codes and moving players (functions) | #120 | Review, on #119 |
| F5 | `reviewSubmission` approves or rejects once | #121 | Review, on #120 |
| F6 | Pause, end, freeze (functions) | #122 | Review, on #121 |
| I3 | Retention job and `deleteMyData` (functions) | #123 | Review, on #122 |
| I4 | Consent version check, legal drafts | #124 | Review. Hold: legal gaps below |
| I5 | Event rehearsal script | #131 | Review. Hold with #124 |

**Ops** (one stack, Review; the user does the console steps in `docs/ops/` first):

| Ticket | What | PR | Status |
|---|---|---|---|
| H1 | Staging and production environments | #125 | Review (base `main`) |
| H2 | Deploy pipeline with WIF | #126 | Review |
| H3 | Preview link per PR | #127 | Review |
| H4 | App Check | #128 | Review |
| H5 | Error monitoring (Sentry) | #129 | Review |
| H6 | Backups and restore runbook (docs) | #130 | Review |

**Quality**:

| Ticket | What | PR | Status |
|---|---|---|---|
| I0 | Smoke E2E on the seeded emulators | #150 (issue #138) | Review |
| I1 | E2E journeys | #98 | Planned, after #150 |
| I2 | Accessibility and bundle size checks | #99 | Planned |

**Organiser screens** (E2, F1-F3, F4-F6 UI): 26 build tickets in 6 waves in the organiser build tickets doc, **Not ticketed** on GitHub yet (needs the user's OK). They are blocked on #119-#122 merging.

| Wave | Tickets |
|---|---|
| 0 Design PNGs | O0 |
| 1 Server gaps | S1 review hold and reason, S2 start now and event times, S3 create teams by count and remove member |
| 2 Shell | E2.1-E2.3 organiser shell, sign-in, event switcher; O1 shared components |
| 3 Live day | F5.1-F5.4 review queue (undo, offline), F6.1-F6.3 live view, controls, leaderboard |
| 4 Teams | F4.1-F4.5 teams, codes, QR print sheet |
| 5 Setup | F1 events, F2.1-F2.3 tasks and place picker, F3 quiz builder; W1 two panes |

Before these become issues, the tickets need the `ticket.yml` sections, and these holes need answers: `/organiser` is unreachable for users without a team (`AppRoutes`), an anonymous player loses their team on organiser sign-in, logout must clear event and outbox, and organiser E2E joins the #150 suite.

**Player leaderboard and event states**: G1 frames (#89), G2 leaderboard (#90), G3 event states and results (#91). Planned, after F6.

## Next steps, in order

1. Merge #150 (smoke E2E) and make it a required check.
2. Close the stale issues listed above (#18, #30-#34, #36, #37, #77, #78). Update the README "Status" section, which still says joining is broken.
3. Merge the organiser functions stack #119 → #123. Hold #124 and #131.
4. Fix the security follow-ups #147, #140, #141.
5. User creates the organiser build issues; build waves 1-3 first (server gaps, shell, review, live), then teams and setup.
6. D3 (#79), #35 and #38 on the player side.
7. Console setup from `docs/ops/`, then merge H1-H6 and deploy to staging.
8. Settle the legal gaps, merge #124, then G1-G3, I1, I2, and the rehearsal on staging (I5, #102).
9. First production event.

## Decisions that bind

Full logs: the Stage 2 plan doc ("Decision log", "Blocking questions answered (2026-12-12)") and the tickets docs. The ones agents trip over most:

- Joining: `joinTeam` function, anonymous first, optional email link, many players per team, random codes and QR, `teamId` claim, only organisers move players, one team per event.
- Task types in v1: GPS, photo, video, quiz. No hard GPS block. Photo and video score at once; organisers can reject, which reopens the task.
- Quiz: answers private, checked on the server, 3 tries per task.
- Every task has `unlockAt` (event start by default); the client filters with a 60 s margin.
- Organisers sign in by email link. Staff invites (E3) are not in v1. Staff grants need a verified email and `--role`.
- Organiser side lives in the same PWA under `/organiser`, mobile first. Teams join before start; the event opens at a set time.
- Leaderboard is live; organisers can freeze it.
- Retention: media 30 days, member data 90 days.
- Rehearsal targets: p95 under 1.5 s, 0 errors, under $1 for 50 teams over 2 hours.
- Process: tests first, criteria mapped to tests, merge into `main` only with merge commits, no "next push" promises. When an agent would ask, it picks the recommended option and logs it; merges, deploys and real Firebase writes go to the user.

## Open decisions with the user

- Legal: 4 high gaps from the consent review. The in-app privacy text is wrong, the "accept privacy" checkbox is not valid consent (recommend contract basis plus a notice link), no age handling, no delete-my-data UI. Also legal sign-off of `docs/legal` drafts before the first deploy.
- Creating the 26 organiser build issues, and the place picker defaults (Photon geocoder, 40 m radius, tasks can move after start).
- App Check on staging (#149) and per-IP limit on `joinTeam` (#141).
- Map tiles: CARTO needs a key and commercial terms check before launch; self-hosted PMTiles later.
- The `unpublished` branch is deleted after group F.

## Reference

- Visual roadmap page (same content, for people): https://claude.ai/artifact/KAGJ3rd5o5MiRDFDJkgr3Z
- Stage 2 and v1 ticket plan (decision log, blocking questions): https://claude.ai/artifact/BTnMGq7HsVep6R9Jv2B6WF
- Merge guide: https://claude.ai/artifact/KA2br6rqkaz4GZsNcLQDYk
- Design system v2: https://claude.ai/artifact/4NkjoKb8Cxq9wMMVG1sQrN
- Screens v2 board: https://claude.ai/artifact/BgrgDH88cHdE9TgksSko7d
- Organiser design (43 screens): https://claude.ai/artifact/H28mTAPJx67TUNbraXtF2K
- Organiser build tickets: https://claude.ai/artifact/52toxrGo58YRiDxvQX6FK8
- Consent and legal review: https://claude.ai/artifact/Cr6qXtWR7gQVEFQueBegcR
- Process post-mortem (D1/D2): https://claude.ai/artifact/T4w71MBdNoBz4mz4odzsP9
- Data model: `docs/specs/data-model.md`. Spec template: `docs/specs/TEMPLATE.md`
