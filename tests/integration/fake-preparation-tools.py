#!/usr/bin/env python3
"""Record leaf effects for the real GUI preparation Make entrypoints."""

import json
import os
from pathlib import Path
import signal
import sys

state_path = Path(os.environ["GUI_PREPARATION_STATE"])
state = json.loads(state_path.read_text())
arguments = sys.argv[1:]
tool = "docker" if Path(sys.argv[0]).name == "docker" else arguments.pop(0)

state["calls"].append([tool, *arguments])
state_path.write_text(json.dumps(state))

if tool == "lock":
    if "adapter_exit" in state:
        raise SystemExit(state["adapter_exit"])

    command = arguments[arguments.index("--") + 1 :]

    os.execvp(command[0], command)
elif tool == "host-tools":
    if state.get("host_failure"):
        raise SystemExit(17)

    if not state.get("host_ready"):
        state["calls"].append(["acquire-host-tool"])
        state["host_ready"] = True
elif tool == "npm-build":
    state["npm_label"] = "f" * 64
elif tool == "generated-check":
    raise SystemExit("Generated API sources are stale in this fixture")
elif tool == "docker":
    if arguments[:2] == ["image", "ls"]:
        if state.get("inventory_failure"):
            raise SystemExit(19)

        if "--digests" in arguments:
            for image in state["images"]:
                (repository, digest) = image.split("@")
                repository = repository.rsplit(":", 1)[0].removeprefix("docker.io/").removeprefix("library/")

                print(f"{repository}@{digest}")
        elif state.get("npm_label"):
            print("sha256:" + "a" * 64)
    elif arguments[:2] == ["image", "inspect"]:
        if state.get("receipt_failure"):
            raise SystemExit(23)

        print(state.get("npm_label", ""))
    elif arguments[0] == "pull":
        if state.get("pull_failure"):
            raise SystemExit(29)

        state["images"].append(arguments[1])
    else:
        raise SystemExit(f"Unexpected preparation Docker effect: {arguments}")
else:
    raise SystemExit(f"Unexpected preparation tool: {tool}")

state_path.write_text(json.dumps(state))

if state.get("interrupt_after") == state["calls"][-1]:
    del state["interrupt_after"]
    state_path.write_text(json.dumps(state))
    os.kill(os.getpid(), signal.SIGTERM)
