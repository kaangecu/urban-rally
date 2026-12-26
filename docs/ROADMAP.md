# Urban Rally roadmap

Status as of **26 December 2026**. This is the one place that says what is built, what is in review and what comes next. Agents: read it before planning work, and update the status of a row in the same PR that changes it. GitHub issues and PRs are the source of truth when they disagree with this file; binding decisions live in `docs/decisions.md`.

Legend: **Done** = merged to `main`. **Review** = open PR. **Planned** = issue exists, no PR. **Not ticketed** = designed or decided, no issue yet. **Proposed** = suggested here, not yet agreed. **Blocked** = waits on the named item.

## Goal and what v1 means

Rework the architecture of the old prototype and ship a market-ready v1: student organisations run a city scavenger hunt, teams join with a code or QR, follow a map and complete GPS, photo, video and quiz tasks, organisers set up the event, review submissions and run the live day.

v1 is reached when all of these are true:

1. A player can join, play every task type and see their score, with all scoring on the server. **Done** (Stage 2)
2. An organiser can sign in, create an event, tasks and teams, review photos and videos, and pause, end or freeze the event. Staff roles, team codes and review functions **Done**; pause, end and freeze in review; screens not built.
3. Players see a live leaderboard, a pause screen, an ended screen with results, and why a photo was rejected. Planned (G1-G3, P1).
4. Staging and production projects exist, CI deploys with approval, App Check, monitoring and backups are on. Review (H1-H6), needs console setup.
5. Retention, delete-my-data and the legal texts are in place and signed off. Retention in review; 14 legal choices open.
6. E2E journeys for players and organisers, accessibility and a full event rehearsal on staging pass. Smoke E2E **Done**, rest planned.

## Architecture

### On `main` today

- **Client**: React 19, Vite 7, TypeScript, Tailwind 4 (`@theme` tokens, Night and Daylight themes, style direction "E · Blend"), Zustand, Leaflet with CARTO tiles (dark at night), React Router 7 screen URLs, `vite-plugin-pwa` with an update prompt. Self-hosted fonts.
- **Auth**: anonymous first. `useAuthSession` drives the join screen. Optional email sign-in link links to the same account (`linkWithCredential`). Team membership lives in the `teamId` and `eventId` custom claims. Staff roles are claims too, granted by `scripts/grant-staff.ts` (verified email, `--role`).
- **Cloud Functions** (`functions/`, own CommonJS package, compiles `../shared`): `joinTeam`, `leaveTeam`, `addEmail`, `submitTask` (server scoring, 3 quiz tries), `createTeams`, `regenerateTeamCode`, `moveMember` (staff only, `requireStaff`), `reviewSubmission` (approve or reject once; reject reopens the task), `ping`.
- **Shared code** (`shared/`): one schema with Firestore converters, quiz answer checking, join codes, consent version.
- **Data**: `events`, `tasks` (with `unlockAt`), `teams/{id}/members/{uid}`, private quiz answers, `quizAttempts`, `submissions` (client create denied). Spec: `docs/specs/data-model.md`.
- **Rules**: player rules check team claims and only unlocked tasks of their own event; staff rules check the staff claim and tenant. Submission media (`submissions/...`) is write-once; the unused `uploads/` path in `storage.rules` still allows any team member to write.
- **Local dev**: emulators as `demo-urban-rally`, `npm run seed:emulator` (random codes, 2 events), works without `.env`.
- **Quality gates**: `npm run check` in CI, smoke E2E on the seeded emulators (`npm run test:e2e:ci`), CodeQL, PR gate (template sections), resolved threads required, merge into `main` only, Claude review when a PR is marked ready.

### Target for v1 (not on `main` yet)

- **Organiser functions still to merge or build**: `setEventState` (pause, end, freeze; #122), retention job and `deleteMyData` (#123), review holds, reject reasons, `needsCheck`, `lastActivityAt` (S1; hold storage and `expect` are proposed decisions 33-34), start now and event times (S2), create teams by count and `removeMember` (S3).
- **Organiser app** (proposed, O5 / decisions 28-31, awaiting Kaan): a lazy `OrganiserApp` mounted in `App` on `/organiser` *before* the player auth gate, with its own email-link flow, uid-keyed state and device theme. Mobile first, two panes from 1280px.
- **Environments**: `src/config/environment.ts`, new prod project `urban-rally-prod`, today's project becomes staging, Workload Identity Federation deploys with prod approval, preview channel per PR, App Check, Sentry, managed backups (H1-H6).
- **Legal in the app**: correct privacy text, join without a consent checkbox, split terms and privacy versions, delete-my-data screen, organiser contact on the join screen (see phase 5).

## Before the organiser tickets can start

The organiser build tickets are in the "Tickets v2 (19 Dec)" tab of the organiser build tickets doc: 32 tickets in 6 waves, with decisions 1-44. None is a GitHub issue yet, and the ticket designs below rest on decisions that are still proposed until step 1. This is everything that must happen first, in order.

| # | What | Who | Unblocks | State on 26 Dec |
|---|---|---|---|---|
| 1 | Kaan reviews decisions 27-44 (and 1-26) and says yes to creating the issues | Kaan | Every organiser ticket | Waiting. Six are marked critical (28-31, 33, 34) |
| 2 | Create the 32 issues through the API with the `ticket.yml` sections, labels and `Depends on` links; point #82-#88 to their sub-tickets | Claude | Picking up work, the second developer | Blocked on 1 |
| 3 | Merge F6 #122 (pause, end, freeze), then I3 #123 (retention). #123's PR gate turns green once its base is `main` | Kaan | S2 (needs #122), S1 (needs #123) | Both ready, CI green |
| 4 | O0: design PNGs in `docs/design/organiser/` and a `--scheme` flag on the screenshot script | Cloud chore | The artboard reference every screen ticket reads | Can start now |
| 5 | S3: create teams by count, `removeMember` | Paired | F4.3, F4.4 | Can start now (#120 merged) |
| 6 | S2: start now, paused time, `setEventTimes` | Paired | F1, F6.1-F6.3 | After #122 |
| 7 | S1: `reviewHolds/{submissionId}`, reject reasons, `needsCheck`, `lastActivityAt`, `expect` precondition on `reviewSubmission` | Paired | F5.x, F6.1, P1, F4.1 | After #123 |
| 8 | Fix #147 (`submitTask` checks membership, not only the claim) | Paired | A moved or removed player must not keep scoring while organisers review | Planned |
| 9 | Merge PR #152 (second-developer setup), re-import the ruleset (1 approval, code owners, last push), mark at least 3 issues `ready` | Kaan | Inviting the second developer | #152 draft |
| 10 | G1 frames (#89), then G3 (#91, player pause and ended screens) | Design, then cloud | F6.2's player-facing criterion | Not started |

These do **not** block the organiser work: H1-H6 (nothing deploys before v1), D3 #79 (the organiser app is a separate lazy chunk) and most legal choices. The exception is **F1 (event details)**: it should wait for the audience/age and organiser-contact choices, because both add event fields.

Conflict hotspots, one PR at a time: `src/App.tsx` (E2.1 and D3), `firestore.rules` and `firestore.indexes.json` (S1-S3 and every staff screen that adds a query), `functions/src/index.ts` exports (S1-S3, legal functions).

## Feature roadmap to v1

Ordered by phase; rows in one phase can run in parallel where their dependencies allow. **Lane K** is Kaan pairing with agents on rules, auth, functions and anything security-related. **Lane D** is the second developer, UI first, each issue starting with a failing-tests draft PR for Kaan to approve (decision 15). **Cloud** is a chore an agent can run beside either lane.

### Phase 1 · Server gaps and organiser shell (start now)

| Lane | Tickets | Depends on |
|---|---|---|
| K | S3 → S2 → S1, one PR each in this order so rules and index changes don't collide; #147 | #122, #123 |
| K | E2.1 route split, organiser session and guard (touches `App.tsx`) | #119 (merged) |
| K | E2.2 organiser sign-in by email link (own `sendOrganiserLink` / `completeOrganiserLink`) | E2.1 |
| D | O1a display components, O1b input components | none |
| D | E2.3 current event, status and switcher | E2.1 |
| D | E2.4 layout, tabs, banners, logout (uid-keyed state; unbuilt tabs show "Coming in a later release") | E2.2, E2.3, O1a |
| Cloud | O0 design PNGs; OE1 organiser E2E harness (`e2e/organiser.spec.ts`) after E2.2 | — |

### Phase 2 · Live day: review queue and live view

| Lane | Tickets | Depends on |
|---|---|---|
| D | F5.1 review queue → F5.2 check a photo or video (tap to play) → F5.4 checked history | S1, E2.3, E2.4, O1a |
| K | F5.3 reject sheet, 5 s undo, offline outbox (uid-keyed, logout flush) | F5.2, S1 |
| D | P1 player sees a rejected task, its reason and "Send a new photo"; #142 redo a rejected photo or video | S1, #121 |
| D | F6.1 live overview | S1, S2, F5.1 |
| K | F6.2 event controls (pause, extend, end) | F6.1, S2, G3 #91 |
| D | F6.3 leaderboard and freeze | F6.1, S2 |
| Cloud | G1 leaderboard and results frames (#89) | — |
| D | G2 leaderboard screen (#90), G3 event states and results (#91) | G1, #122 |

### Phase 3 · Teams

| Lane | Tickets | Depends on |
|---|---|---|
| D | F4.1 teams list and search → F4.2 team detail, code and QR (wake lock) → F4.5 print sheet (A4, checked with Playwright `page.pdf()`) | E2.4, O1a, O1b, #120 |
| K | F4.3 player detail, move and remove; F4.4 add teams by count and names | F4.2, S3 |

### Phase 4 · Event setup

| Lane | Tickets | Depends on |
|---|---|---|
| D | F2.1 tasks list and map → F2.2 wizard: type and content → F2.3 wizard: points, check and save | E2.4, O1a |
| K | F2.4 place picker (proposed defaults O6: Photon geocoder, 40 m default radius, 25-300 m) | F2.3 |
| D | F3 quiz builder (multiple choice only) | F2.4 |
| K | F1 event details and new event ("Make it live" is required before codes work) | S2, E2.3, F2.4, legal choices on audience and organiser contact |
| D | W1a, W1b two panes from 1280px | the tabs they wrap |

### Phase 5 · Legal implementation (Proposed, not ticketed)

These follow from the consent and legal review. Three of 17 choices are picked (contract basis with consent only for extras; one Join button with a notice link; split versions); 14 are open. Issues get written once the choices are in.

| Lane | Work | Notes |
|---|---|---|
| K | L1 replace the in-app privacy text with the reviewed `docs/legal` text (#124 drafts) | High gap: today's text is wrong |
| K | L2 join without the required "accept privacy" checkbox: one Join button plus a notice link | Picked |
| K | L3 split `CONSENT_VERSION` into terms and privacy versions, no mid-event gate | Picked; changes #124 |
| D | L4 delete-my-data screen calling `deleteMyData` (#123) | Needed for GDPR and app stores |
| K | L5 event audience or age setting, set by the organiser | Open choice; adds an event field (F1) |
| D | L6 organiser name and contact on the join screen | Needed before the first event; adds event fields (F1) |
| D | L7 optional photo show-at-event consent and a report link (DSA Art 16) | Open choices |
| K | L8 CARTO key and commercial terms check; later self-hosted PMTiles | Before launch |
| K | Merge I4 #124, then I5 #131 | Hold until L1-L3 are agreed |

### Phase 6 · Player polish and cleanup (any time)

- Lane D: D3 #79 split the big components (after E2.1 lands, to avoid `App.tsx` conflicts); #35 join in two screens with the code checked first; #38 offer email sign-in after the first task; #144 remove the join flash; #146 PWA update check and Lighthouse run.
- Lane K: #143 narrow `TaskType` and drop legacy fields; #140 member email server-only; #148 clean up never-joined anonymous accounts.

### Phase 7 · Environments and launch readiness

| Lane | Work | Depends on |
|---|---|---|
| Kaan | Console steps in `docs/ops/` (prod project, WIF pool, reCAPTCHA Enterprise, Sentry, backups) | — |
| K | Merge H1 #125 → H6 #130; decide #149 (App Check on staging) and #141 (joinTeam limit) | console steps |
| Cloud | I1 E2E journeys (#98), I2 accessibility and bundle checks (#99) | phases 1-4 |
| K | Deploy to staging, I5 rehearsal on staging (#102: p95 under 1.5 s, 0 errors, under $1 for 50 teams over 2 h) | H1-H6, #131 |
| Kaan | First production event | everything above |

### After v1 (parked)

Hints on the player side (P2), event theme for players (P3), push notifications (P4), staff invites (E3), more European countries (re-check the member-state list in the legal research), self-hosted map tiles, deleting the `unpublished` branch after group F.

## Milestones done so far

| Milestone | PRs | Done |
|---|---|---|
| Stage 0 · cleanup and safety: rules lockdown, agent setup, lint, CI, docs archive, seed-script guard, UI skill and agents | #1-#6, #8-#12 | Oct-Dec 2026 |
| Design: design system v2, screens v2 board (style E), organiser design (43 screens), organiser build tickets v2 | — | Oct-Dec 2026 |
| Screens v2 · player UI port: copy, tokens, fonts, components, task list, map, task detail, camera, uploads, video, quiz, dark tiles | #40-#63, #134 | 18 Dec |
| Stage 2 · architecture: A1-A5, B1-B4, C1-C4, D1, D2, D4 | #103-#118, #135 | 18 Dec |
| Process gates from the D1/D2 incident: ruleset, PR gate, templates, Claude review, App-level test | #136, #137, #139 | 18 Dec |
| I0 smoke E2E | #150 | 19 Dec |
| E1 staff roles, F4 team codes and moving players, F5 `reviewSubmission` | #119, #120, #121 | 19 Dec |

Open PRs: F6 #122 → I3 #123 → I4 #124 → I5 #131 (one stack); H1 #125 → H6 #130 (one stack); #152 second-developer setup (draft); #151 this roadmap.

## Decisions that bind

`docs/decisions.md` (from #152) is the list agents follow, and only its **accepted** entries bind. The accepted ones agents trip over most:

- Joining: `joinTeam` function, anonymous first, optional email link, many players per team, random codes and QR, `teamId` claim, only organisers move players, one team per event.
- Task types in v1: GPS, photo, video, quiz. No hard GPS block. Photo and video score at once; organisers can reject, which reopens the task.
- Quiz: answers private, checked on the server, 3 tries per task. Every task has `unlockAt`.
- Organisers sign in by email link. Staff invites are not in v1.
- Leaderboard is live; organisers can freeze it. Retention: media 30 days, member data 90 days.
- Process: tests first, criteria mapped to tests, merge into `main` only, no "next push" promises. When the code, the issue or an accepted decision doesn't answer a product, UX, data-model, rules, dependency or architecture question, follow AGENTS.md: stop, post two or three options with a recommendation on the issue, label it `needs-decision` and wait. Merges, deploys and real Firebase writes go to Kaan.

**Proposed, awaiting Kaan (don't build on these without asking):**

- O5 / organiser decisions 28-31: `/organiser` is its own lazy app routed before the player gate, with its own email-link flow, one session per browser and uid-keyed state.
- Organiser decisions 33-34: review holds in staff-only `reviewHolds`; `reviewSubmission` takes an `expect` state. Decision 32: every staff query filters `tenantId` and `eventId`.
- O6: design defaults (hint 20 pts, radius 25-300 m with 40 m default, Photon geocoder, tasks can move after the start, paused time added to the end).
- The rest of organiser decisions 27-44, and the L1-L8 legal work in phase 5.

## Open decisions with Kaan

- Organiser decisions 27-44, and creating the 32 issues.
- 14 legal choices (audience and age, organiser contact, photo consent, DPA, report link and others).
- Second-developer follow-ups: review credential, which areas, OS (bash hooks need WSL on Windows), code ownership (the repo has no LICENSE).
- App Check on staging (#149) and a per-IP limit on `joinTeam` (#141).

## Reference

- Visual roadmap page (same content, for people): https://claude.ai/artifact/KAGJ3rd5o5MiRDFDJkgr3Z
- Organiser build tickets (v2 tab, decisions 1-44): https://claude.ai/artifact/52toxrGo58YRiDxvQX6FK8
- Organiser design (43 screens): https://claude.ai/artifact/H28mTAPJx67TUNbraXtF2K
- Stage 2 and v1 ticket plan (decision log, blocking questions): https://claude.ai/artifact/BTnMGq7HsVep6R9Jv2B6WF
- Merge guide: https://claude.ai/artifact/KA2br6rqkaz4GZsNcLQDYk
- Consent and legal review: https://claude.ai/artifact/Cr6qXtWR7gQVEFQueBegcR
- Second-developer guide: https://claude.ai/artifact/7nVQW67tEptWpi7An6UiUY
- Design system v2: https://claude.ai/artifact/4NkjoKb8Cxq9wMMVG1sQrN
- Screens v2 board: https://claude.ai/artifact/BgrgDH88cHdE9TgksSko7d
- Data model: `docs/specs/data-model.md`. Spec template: `docs/specs/TEMPLATE.md`
