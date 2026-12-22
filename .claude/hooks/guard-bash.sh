#!/usr/bin/env bash
# PreToolUse hook for Bash: blocks commands that touch production, secrets or
# history, however they are worded. Permission rules match command text and
# miss `bash -c`, absolute paths and reordered flags; this checks the whole
# command. Exit 2 blocks the call even when an allow rule matches.
if ! command -v node >/dev/null 2>&1; then
  echo "Guard hook: node not found on PATH, so Bash is blocked. Fix PATH and retry." >&2
  exit 2
fi
node -e '
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  const cmd = String(JSON.parse(s).tool_input?.command ?? "");
  const rules = [
    [/\bfirebase\b[^\n]*\bdeploy\b/, "deploying"],
    [/\bfirebase\b[^\n]*--project[= ]+(?!demo-)/, "a Firebase project other than the demo- emulator project"],
    [/scripts\/(setup|add)-|npm run (setup|add|migrate|deploy)/, "seed, migrate and deploy scripts"],
    [/\bgit\b[^\n]*\bpush\b[^\n]*(\s--force\b|\s-f\b|\s\+\S)/, "force pushes"],
    [/--no-verify\b/, "skipping git hooks"],
    [/\bgh\b[^\n]*\b(pr merge|secret|ruleset)\b/, "merging PRs, secrets and rulesets"],
    [/\bgh api\b[^\n]*\/merge\b/, "merging PRs"],
    [/\bgh\b[^\n]*(\bpr review\b[^\n]*(--approve|-a\b)|\/reviews\b[^\n]*APPROVE)/, "approving PRs"],
    [/(^|[\s\x27"\/=<])\.env(\.(?!example\b)[\w.]+)?(?![\w.])/, "reading .env files"],
  ];
  for (const [re, what] of rules) {
    if (re.test(cmd)) {
      console.error("Blocked by .claude/hooks/guard-bash.sh: " + what + " is for the owner only (see AGENTS.md).");
      process.exit(2);
    }
  }
});
'
