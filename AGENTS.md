# Urban Rally

Mobile-first scavenger-hunt PWA for student organisations: teams join with an access code, follow a Leaflet map, and complete photo, video and quiz tasks. React 19 + Vite 7 + TypeScript + Tailwind 4 + Zustand, on Firebase (anonymous auth, Firestore, Storage). Node 22 (see `.nvmrc`).

## Commands

- `npm run dev`: start the app locally
- `npm run lint`: ESLint
- `npm run type-check`: TypeScript, no output files
- `npm run test:run`: Vitest, single run
- `npm run build`: type-check and production build
- `npm run check`: all of the above in one go. CI runs the same command
- `npm run test:rules`: rules and Cloud Functions tests against the emulators (needs Java)
- `npm run test:e2e:ci`: Playwright smoke tests (`e2e/`) on freshly seeded emulators against a build of the app
- `npm run emulators`: local Auth, Functions, Firestore and Storage. Then `VITE_USE_EMULATOR=true npm run dev` points the app at them
- `npm run seed:emulator`: reset the emulators to one playable game (refuses anything but the emulators)

## Layout

- `src/features/`: one folder per feature (`auth`, `map`, `submissions`, `tasks`)
- `src/services/`: Firebase reads and writes
- `functions/`: Cloud Functions, its own package (`npm ci --prefix functions`)
- `src/store/`: Zustand stores
- `src/components/`, `src/hooks/`, `src/utils/`, `src/types/`: shared code
- `firestore.rules`, `storage.rules`: security rules (human-reviewed only)
- `scripts/`: one-off data and setup scripts
- `docs/ROADMAP.md`: what is done, in review and next. Read it before planning; update its rows in the PR that changes them

## UI work

- Load the `ui` skill (`.claude/skills/ui/SKILL.md`) before changing anything visible.
- Tokens live in `src/index.css` (`@theme`) and `src/utils/theme.ts`. Reuse the existing `glass-*` and `neon-*` classes and `themeClasses` before writing new styles.
- No new raw palette classes (`bg-gray-500`), hex values or arbitrary `[...]` classes in new code.
- Touch targets at least 44px; text at least 14px, except short uppercase labels at 13px; inputs 16px.
- Every screen needs its empty, loading and error states, a 390px phone layout, and both the light and cyberpunk themes.
- Check UI changes with a 390×844 screenshot and the `ui-reviewer` subagent (at most 2 rounds). Its review is advice, not a gate.
- Never run `--update-snapshots` unless I ask.

## Rules

- Before saying a task is done, run `npm run check` and show the output. If you touched `firestore.rules` or `storage.rules`, also run `npm run test:rules`.
- Change or delete tests only when I explicitly ask. If a task seems to require it, stop and say so
- Make the smallest change that solves the task. No speculative features, abstractions or refactors (YAGNI).
- No new or upgraded dependencies without asking first.
- Edit files in place. Never create `.enhanced`, `.new` or `v2` copies.
- No new docs or status reports unless asked.
- Ignore `docs/archive/`: old notes that are outdated and contradict the code.
- Never deploy, migrate, or touch the real Firebase project. Use the emulators.
- Never read or print `.env` files or credentials.
- The seed scripts (`setup-*`, `add-*`) write to the real Firebase project, so don't run them.

## Workflow

One task per session. I `/clear` between tasks, and after two failed corrections on the same issue.

For each change:

1. Explore: read only the files the task needs.
2. Plan: use plan mode unless the change fits in one sentence. Anything bigger than a few files gets a one-page spec from `docs/specs/TEMPLATE.md` first.
3. Tests first: write failing tests that describe the change and stop so I can read them. Don't change them afterwards without asking. Every acceptance criterion gets a test. Mock Firebase and `src/services/`, not components; a change to routing or data loading adds one test that renders the real `App` at a URL (see `src/App.test.tsx`).
4. Implement until `npm run check` passes.
5. Explain the diff in a few sentences, including anything new to me.
6. Open a small PR (under about 300 lines) with a clear title, filling in `.github/pull_request_template.md`. The `PR gate` check fails on empty sections.

- Bugs: my first attempt at any bug is mine. Explain what you see and where to look; fix it only when I ask.
- Before a merge, run `/code-review`. Add `/security-review` for rules, auth or upload changes. Report findings; don't chase every one.
- Parallel work goes in a separate worktree (`claude --worktree <name>`), at most two sessions at once.
- Cloud sessions only take chores: CI, dependencies, docs, config. Features are paired on my laptop.
- Tickets and specs have "Acceptance criteria → tests" and "Entry points and lifecycle" (see `docs/specs/TEMPLATE.md`). Tickets created through the API copy those sections from `.github/ISSUE_TEMPLATE/ticket.yml`.
- When a logged decision changes a ticket, edit that issue's acceptance criteria in the same step. A speed or refactor pass re-reads the criteria and decisions of every PR it touches.
- Don't stack a feature on a branch where the app can't run end to end. If a decision overrides that, the PR stays draft.
- PRs merge into `main` only, bottom of a stack first. Merged branches are deleted, so GitHub moves the next PR to `main`.
- A review finding gets a commit that fixes it or a linked issue, then its thread is resolved. Never reply "in the next push". Don't mark a PR ready while a thread is open; `main` refuses the merge anyway.
- When the same mistake happens twice, add one line here.

## Review

Check these on every PR, besides correctness, and report each miss:

- For each piece of shared state: who loads it, and does every route that reads it work from a cold load or reload?
- What does logout reset? Can a second team on the same phone see the first team's event, map area, tasks or URL?
- Which async reads can race or land out of order?
- Which decision-log entries touch this ticket, and are they in the diff?
- Does every acceptance criterion have a test that fails without the change?

Severity: an unmet acceptance criterion is at least Medium. A blank or wrong main screen on a reachable path is High.
