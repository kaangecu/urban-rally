# Decisions

The owner's decisions that bind work in this repo. Agents read this file before a ticket and stop when a task conflicts with an accepted entry.

Status is one of:

- **accepted**: binding. Change it only through a new entry that supersedes it.
- **proposed**: context, waiting for the owner.
- **superseded**: history; points to the entry that replaced it.

Add the newest entry at the top. Link the issues it changes and update their acceptance criteria in the same PR.

| # | Date | Decision | Status | Issues |
|---|---|---|---|---|
| 1 | 2026-12-19 | A second developer works on `ready` issues with Claude Code. The owner makes every product, UX, data-model, rules, dependency and architecture decision and merges every PR. | proposed | |
