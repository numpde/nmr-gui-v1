#!/usr/bin/env python3
"""Record rehearsal boundary calls without granting access to a Docker engine."""
import json
import os
from pathlib import Path
import signal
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

        if os.environ.get("REHEARSAL_FAIL_DOWN"):
            print(f"Fixture teardown denied: {arguments[-1]}", file=sys.stderr)
            sys.exit(2)
        sys.exit(0)

    raise SystemExit(f"Unexpected fixture Make invocation: {arguments}")

if tool == "docker":
    network_case = os.environ.get("REHEARSAL_NETWORK_CASE", "")
    network_state = Path(os.environ["REHEARSAL_NETWORK_STATE"])
    if arguments[:2] == ["network", "create"] and network_case:
        network_state.write_text(json.dumps({"name": arguments[-1], "id": "created-network-id"}))
        if network_case != "missing-receipt":
            print("created-network-id", flush=True)
        if os.environ.get("REHEARSAL_CREATE_SIGNAL"):
            os.kill(int(os.environ["REHEARSAL_CONTROLLER_PID"]), int(os.environ["REHEARSAL_CREATE_SIGNAL"]))
            sys.exit(0)
        sys.exit(37)
    if arguments[:2] == ["network", "ls"]:
        if network_case == "admission-unavailable":
            print("Fixture network inventory unavailable", file=sys.stderr)
            sys.exit(19)
        if network_case == "cleanup-unavailable" and network_state.exists():
            print("Fixture cleanup inventory unavailable", file=sys.stderr)
            sys.exit(19)
        if network_case == "post-removal-unavailable" and any(
            json.loads(line)["args"][:2] == ["network", "rm"]
            for line in Path(os.environ["REHEARSAL_CALL_LOG"]).read_text().splitlines()
        ):
            print("Fixture removal inventory unavailable", file=sys.stderr)
            sys.exit(19)
        if network_state.exists():
            state = json.loads(network_state.read_text())
            if f"name=^{state['name']}$" in arguments:
                print("replacement-network-id" if network_case == "replaced" else state["id"])
                if network_case == "multiple":
                    print("another-network-id")
        sys.exit(0)
    if arguments[:2] == ["network", "rm"] and network_case:
        if network_case == "remove-failed":
            print("Fixture network removal denied", file=sys.stderr)
            sys.exit(23)
        if arguments[2:] != ["created-network-id"]:
            raise SystemExit("Refusing to remove a different fixture network")
        if network_case != "removal-unconfirmed":
            network_state.unlink()
        sys.exit(0)
    if arguments[:2] == ["network", "inspect"]:
        sys.exit(1)
    if arguments[:1] == ["ps"]:
        sys.exit(0)
    raise SystemExit(f"Unexpected fixture Docker invocation: {arguments}")
if tool == "rm":
    sys.exit(1)
raise SystemExit(f"Unexpected fixture tool: {tool}")
