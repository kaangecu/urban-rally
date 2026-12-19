"""Checks a pull request description against .github/pull_request_template.md.

Reads the description from the PR_BODY environment variable (never from the
command line, so PR text can't run as shell). Exits 1 with a reason per problem.
"""
import os
import re
import sys

# PRs opened before the template existed are left as they are
TEMPLATE_SINCE = "2026-12-19T00:00:00Z"
REQUIRED = ["Acceptance criteria → tests", "Checked in a browser"]
TABLE_HEADER = re.compile(r"^\|\s*criterion\s*\|\s*test\s*\|$", re.I)
TABLE_RULE = re.compile(r"^\|[\s:|-]+\|$")


def sections(body: str) -> dict[str, list[str]]:
    """Heading text -> its non-empty lines, with HTML comments removed."""
    body = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    found: dict[str, list[str]] = {}
    current = None
    for raw in body.splitlines():
        line = raw.strip()
        heading = re.match(r"^##\s+(.+?)\s*$", line)
        if line == "---":
            # A rule ends the template: what follows (like the attribution footer) belongs to no section
            current = None
        elif heading:
            current = heading.group(1)
            found[current] = []
        elif current and line:
            found[current].append(line)
    return found


def problems(body: str) -> list[str]:
    found = sections(body)
    out = []
    for name in REQUIRED:
        lines = [l for l in found.get(name, []) if not TABLE_HEADER.match(l) and not TABLE_RULE.match(l)]
        if name not in found:
            out.append(f'Missing the "## {name}" section from the PR template.')
        elif not lines:
            out.append(f'"## {name}" is empty. Fill it in, or write "n/a" and why.')
    for line in found.get("Follow-ups", []):
        if line.lower().strip("-* .") != "none" and not re.search(r"#\d+", line):
            out.append(f'Follow-up without an issue link: "{line}". File an issue and link it as #123.')
    return out


if __name__ == "__main__":
    if os.environ.get("PR_CREATED_AT", "") < TEMPLATE_SINCE:
        print("Opened before the PR template; description not checked.")
        sys.exit(0)
    issues = problems(os.environ.get("PR_BODY", ""))
    for issue in issues:
        print(f"::error::{issue}")
    sys.exit(1 if issues else 0)
