---
description: Post a handoff comment on the current issue before the session ends
---
Write a handoff for the issue this session worked on, so the next session on either developer's machine can pick it up without this conversation.

1. Find the issue number from the branch name, the PR body or this conversation. If you can't tell, ask.
2. Draft a comment with these headings, each a few short lines, facts only:
   - **Done**: commits or PRs, with links
   - **Left**: what remains against the acceptance criteria
   - **Open questions**: anything that needs the owner's decision (also label the issue `needs-decision`)
   - **Learned**: traps or facts the next session needs; if one should apply to every session, propose an AGENTS.md line in a PR instead
3. Write the draft to a temporary file (for example `/tmp/handoff-<number>.md`) with the editor tool, never inline on the command line: backticks and `$(...)` in a double-quoted body run as commands, and an apostrophe breaks a single-quoted one.
4. Show the draft, then post it with `gh api -X POST repos/{owner}/{repo}/issues/<number>/comments -F body=@/tmp/handoff-<number>.md` once the person agrees.
