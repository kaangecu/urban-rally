#!/usr/bin/env bash
# PreToolUse hook for Bash: blocks commands that touch production, secrets or
# history, however they are worded. Permission rules match command text and
# miss `bash -c`, absolute paths and reordered flags; this checks the whole
# command. Exit 2 blocks the call even when an allow rule matches, and every
# failure here (no node, unreadable input) blocks too.
if ! command -v node >/dev/null 2>&1; then
  echo "Guard hook: node not found on PATH, so Bash is blocked. Fix PATH and retry." >&2
  exit 2
fi
node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  let raw;
  try {
    raw = String(JSON.parse(s).tool_input?.command ?? "");
  } catch {
    console.error("Guard hook: could not read the command, so it is blocked.");
    process.exit(2);
  }
  // One line: backslash continuations and newlines must not split a match.
  const cmd = raw.replace(/\\\r?\n/g, " ").replace(/\s+/g, " ");
  // The Firebase CLI as a command (not the word in a path or a grep).
  const fb = /(^|[;&|(`]\s*|\bnpx\s+|\/)firebase(-tools)?(\s|$)/;
  const fbDemo = /(--project|-P)[= ]+demo-/;
  const fbHarmless = /(^|[;&|(]\s*)firebase (--version|-V|--help|help)\s*$/;
  const write = /(-X|--method)[= ]*(PUT|POST|PATCH|DELETE)\b|\s-[fF]\s|--(field|raw-field|input)\b/i;
  const rules = [
    [(c) => /\bfirebase(-tools)?\b.*\bdeploy\b/.test(c), "deploying"],
    [(c) => fb.test(c) && !fbDemo.test(c) && !fbHarmless.test(c), "Firebase commands without --project demo-… (the default project is the real one)"],
    [(c) => /\bfirebase\b.*(--project|-P)[= ]+(?!demo-)/.test(c), "a Firebase project other than the demo- emulator project"],
    [(c) => /scripts\/(setup|add)-|npm run (setup|add|migrate|deploy|firebase:)/.test(c), "seed, migrate, deploy and real-project scripts"],
    [(c) => /\bgit\b.*\bpush\b.*(\s--force\b|\s-f\b|\s\+\S)/.test(c), "force pushes"],
    [(c) => /--no-verify\b|core\.hooksPath|\bHUSKY=0\b/.test(c), "skipping git hooks"],
    [(c) => /\bgh\s+(pr\s+merge|secret|ruleset)\b/.test(c), "merging PRs, secrets and rulesets"],
    [(c) => /\bgh api\b.*\/merge\b/.test(c), "merging PRs"],
    [(c) => /\bgh api\b.*\/(rulesets|branches\/[^ ]+\/protection|(actions|dependabot|codespaces)\/secrets|environments\/[^ ]+\/secrets)\b/.test(c) && write.test(c), "changing secrets and rulesets"],
    [(c) => /\bgh\b.*(\bpr review\b.*(--approve|-a\b)|\/reviews\b.*APPROVE)/.test(c), "approving PRs"],
    [(c) => /(^|[\s\x27"\/=<])\.env(\.(?!example\b)[\w.]+)?(?![\w.])/.test(c), "reading .env files"],
  ];
  for (const [test, what] of rules) {
    if (test(cmd)) {
      console.error("Blocked by .claude/hooks/guard-bash.sh: " + what + " is for the owner only (see AGENTS.md).");
      process.exit(2);
    }
  }
});
'
