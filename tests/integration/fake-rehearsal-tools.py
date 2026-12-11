#!/usr/bin/env python3
"""Record rehearsal boundary calls without granting access to a Docker engine."""
import json
import os
from pathlib import Path
import sys

tool = Path(sys.argv[0]).name
arguments = sys.argv[1:]
if tool == "git":
    if arguments[0] == "clone" and os.environ.get("REHEARSAL_FAIL_CLONE"):
        target = Path(arguments[-1])
        target.mkdir(parents=True)
        (target / "partial-clone").touch()
        sys.exit(128)
    os.execv(os.environ["REHEARSAL_REAL_GIT"], ["git", *arguments])
if tool == "rm" and not (
    arguments[:1] == ["-rf"] and os.environ.get("REHEARSAL_FAIL_REMOVE")
):
    os.execv(os.environ["REHEARSAL_REAL_RM"], ["rm", *arguments])

with open(os.environ["REHEARSAL_CALL_LOG"], "a", encoding="utf8") as stream:
    stream.write(json.dumps({"tool": tool, "cwd": str(Path.cwd()), "args": arguments}) + "\n")

if tool == "make":
    if "guard-host-output-tools" in arguments:
        sys.exit(2 if os.environ.get("REHEARSAL_FAIL_HOST_TOOLS") else 0)
    sys.exit(2 if os.environ.get("REHEARSAL_FAIL_DOWN") else 0)
if tool == "docker":
    sys.exit(1 if arguments[:2] == ["network", "inspect"] else 0)
if tool == "rm":
    sys.exit(1)
raise SystemExit(f"Unexpected fixture tool: {tool}")
