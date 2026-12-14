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
    os.environ.get("REHEARSAL_FAIL_REMOVE") and Path(arguments[-1]).is_dir()
):
    os.execv(os.environ["REHEARSAL_REAL_RM"], ["rm", *arguments])

with open(os.environ["REHEARSAL_CALL_LOG"], "a", encoding="utf8") as stream:
    stream.write(json.dumps({"tool": tool, "cwd": str(Path.cwd()), "args": arguments}) + "\n")

if tool == "make":
    if "guard-host-output-tools" in arguments:
        sys.exit(int(os.environ.get("REHEARSAL_FAIL_HOST_TOOLS", "0")))

    for argument in arguments:
        if argument.startswith("integration/") and argument.endswith("/prepare"):
            sys.exit(int(os.environ.get("REHEARSAL_FAIL_PREPARATION", "0")))

        if argument.startswith("integration/") and argument.endswith("/check"):
            sys.exit(0 if os.environ.get("NMR_TOPOLOGY") == argument.split("/")[1] else 2)

    if any(argument.endswith("/down") for argument in arguments):
        if os.environ.get("DOCKER_HOST", "").startswith("unix:///tmp/nmr-gui-missing-docker-"):
            sys.exit(2)

        sys.exit(2 if os.environ.get("REHEARSAL_FAIL_DOWN") else 0)

    raise SystemExit(f"Unexpected fixture Make invocation: {arguments}")

if tool == "docker":
    if arguments[:2] == ["network", "inspect"]:
        sys.exit(1)
    if arguments[:1] == ["ps"]:
        sys.exit(0)
    raise SystemExit(f"Unexpected fixture Docker invocation: {arguments}")
if tool == "rm":
    sys.exit(1)
raise SystemExit(f"Unexpected fixture tool: {tool}")
