#!/usr/bin/env python3
"""Does reopening a Claude Code or Codex conversation cost tokens before you type?

Todoist: "Find out whether resuming Claude or Codex costs tokens before I type
anything" (0.2.7). This script only READS the CLIs' own session files. It never
starts, resumes or stops an agent: you do that by hand in another terminal.

    python3 scripts/measure-resume-cost.py claude <session-id>
    python3 scripts/measure-resume-cost.py codex  <session-id>

1. It records the session file (lines, usage lines, token totals).
2. It asks you to resume that session in another terminal
   (claude --resume <id>   or   codex resume <id>), wait ~20 s, and quit
   WITHOUT sending a message.
3. It reads the file again and reports what was appended, including any new
   usage/token_count records. New usage == resuming cost tokens.

Use a throwaway session: resuming may append to it. Paths are printed with ~.

TODO(you): run it for both CLIs, paste the two reports into
docs/roadmap-0.2/RESUME-COST.md, and only then let the UI claim anything.
"""
import glob
import json
import os
import sys

HOME = os.path.expanduser("~")


def tilde(path: str) -> str:
    return "~" + path[len(HOME):] if path.startswith(HOME) else path


def find_session(cli: str, session_id: str) -> str:
    if cli == "claude":
        pattern = os.path.join(HOME, ".claude", "projects", "*", f"{session_id}.jsonl")
    elif cli == "codex":
        pattern = os.path.join(HOME, ".codex", "sessions", "**", f"rollout-*{session_id}*.jsonl")
    else:
        sys.exit("First argument must be claude or codex")
    matches = glob.glob(pattern, recursive=True)
    if not matches:
        sys.exit(f"No session file for {session_id} ({tilde(pattern)})")
    return max(matches, key=os.path.getmtime)


def usage_of(record: dict) -> dict:
    """Token numbers a record reports, or {} when it reports none."""
    message = record.get("message") if isinstance(record.get("message"), dict) else {}
    usage = message.get("usage") or record.get("usage")
    if isinstance(usage, dict):  # Claude assistant lines and results
        return {k: v for k, v in usage.items() if isinstance(v, (int, float))}
    payload = record.get("payload") if isinstance(record.get("payload"), dict) else {}
    if payload.get("type") == "token_count":  # Codex rollouts: running totals
        info = payload.get("info") or {}
        total = info.get("total_token_usage") or {}
        return {k: v for k, v in total.items() if isinstance(v, (int, float))}
    return {}


def snapshot(path: str) -> dict:
    lines, usage_lines, kinds, last_usage = 0, 0, {}, {}
    with open(path, encoding="utf-8", errors="replace") as handle:
        for raw in handle:
            lines += 1
            try:
                record = json.loads(raw)
            except json.JSONDecodeError:
                continue
            kind = record.get("type", "?")
            kinds[kind] = kinds.get(kind, 0) + 1
            found = usage_of(record)
            if found:
                usage_lines += 1
                last_usage = found
    return {"lines": lines, "usage_lines": usage_lines, "kinds": kinds, "last_usage": last_usage, "bytes": os.path.getsize(path)}


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    cli, session_id = sys.argv[1], sys.argv[2]
    path = find_session(cli, session_id)
    before = snapshot(path)
    print(f"Session file: {tilde(path)}")
    print(f"Before: {before['lines']} lines, {before['usage_lines']} with usage")
    command = f"claude --resume {session_id}" if cli == "claude" else f"codex resume {session_id}"
    input(f"\nNow, in ANOTHER terminal: run `{command}`, wait about 20 seconds, quit WITHOUT typing a message.\nPress Enter here when you have quit... ")
    after = snapshot(path)
    appended = after["lines"] - before["lines"]
    new_usage = after["usage_lines"] - before["usage_lines"]
    print(f"\nAfter: {after['lines']} lines (+{appended}), {after['usage_lines']} with usage (+{new_usage}), {after['bytes'] - before['bytes']} bytes appended")
    new_kinds = {k: after["kinds"].get(k, 0) - before["kinds"].get(k, 0) for k in after["kinds"]}
    print("New records by type:", {k: v for k, v in new_kinds.items() if v} or "none")
    if new_usage > 0:
        print("RESULT: resuming wrote new usage records -> it cost tokens before any message.")
        print("Last usage before:", before["last_usage"])
        print("Last usage after: ", after["last_usage"])
    else:
        print("RESULT: no new usage records -> no measured token cost from reopening alone.")
        print("(Your next message still sends the whole conversation as context.)")


if __name__ == "__main__":
    main()
