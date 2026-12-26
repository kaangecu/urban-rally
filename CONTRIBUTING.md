# Contributing

Urban Rally has one owner (`kaangecu`), who makes the decisions and merges every PR, and developers who work on issues with Claude Code. Your agent reads `AGENTS.md` (through `CLAUDE.md`); this page is the human part.

## Before you start

- A GitHub collaborator invite (Write). You get no Firebase or Google Cloud access and no `.env`: everything runs on the local emulators.
- Node 22 (`.nvmrc`), Java 21 or newer for the emulators, and Claude Code signed in with your own Claude Pro (or Max) account. Never share a login or token between people: Anthropic's terms forbid it.
- `npm ci && npm ci --prefix functions`, then `npm run emulators` and `npm run seed:emulator`, then `VITE_USE_EMULATOR=true npm run dev`.
- Open the repo in Claude Code once and trust the folder, so the shared settings, hooks and permission rules load. Install the pinned plugin with `claude plugin install ponytail@ponytail --scope project`.
- Run `/status`, `claude doctor`, `/plugin` and `/context`, and paste the output into your onboarding issue. It should show this repo's `.claude/settings.json` and `AGENTS.md`, and no personal settings that change the shared rules.

## Personal settings

`.claude/settings.local.json` and `CLAUDE.local.md` are for facts about your machine only (paths, shell). Don't put workflow rules in them, and don't turn off hooks or change the output style: both people's agents must work the same way. If a shared rule gets in your way, propose a change to `AGENTS.md` in a PR.

## Picking up work

| Label | Meaning | Who sets it |
|---|---|---|
| `ready` | Specified and free to take | Owner only |
| `in-progress` | Someone's on it; the issue is assigned to them | Whoever starts |
| `needs-decision` | Blocked on a question for the owner, posted in the issue with options | Whoever hits it |
| `needs-test-review` | Draft PR with only the failing tests, waiting for the owner's OK | Developer |
| `security` | Touches rules, auth or uploads: pair with the owner and run `/security-review` | Owner |

Assign yourself before you start, so two agents never take the same issue. Follow the workflow in `AGENTS.md`: tests first in a draft PR labelled `needs-test-review`, then implement once the owner has said OK, keep PRs under about 300 lines, fill in the PR template and resolve every review thread.

## Sessions and handoff

Work in local Claude Code sessions, where this repo's hooks and permission rules apply; never in a Claude project thread, which skips them. Before a session ends, run `/handoff`: the agent posts what changed, what's left, open questions and anything it learned as a comment on the issue. The next session, yours or the owner's, starts from that comment.

## Decisions

Accepted entries in [`docs/decisions.md`](docs/decisions.md) bind everyone, agents included. Don't decide product, UX, data-model, rules, dependency or architecture questions yourself or let your agent decide them: ask in the issue.

## What the owner reviews

CODEOWNERS sends every change to security rules, `functions/`, `.github/`, `.claude/`, `AGENTS.md` and `docs/` decisions and specs to the owner, and `main` needs the owner's approval of your latest push. The owner merges.
