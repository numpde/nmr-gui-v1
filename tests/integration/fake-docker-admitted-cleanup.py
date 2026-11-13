#!/usr/bin/env python3
import json
import os
import sys

args = sys.argv[1:]
state = json.loads(os.environ["DOCKER_STATE"])
with open(os.environ["DOCKER_CALLS"], "a") as log:
    log.write(json.dumps(args) + "\n")
if args[:2] == ["image", "ls"]:
    print(os.environ["EXPECTED_IMAGE_ID"])
elif args[:2] == ["image", "inspect"]:
    print("a" * 40 if '"revision"' in args[3] else os.environ["EXPECTED_IMAGE"])
elif args[:2] == ["container", "ls"]:
    container = state["container"]
    if container and ("--filter" not in args or args[-1] == "ancestor=" + container["image"]):
        print("c" * 64)
elif args[:2] == ["container", "inspect"]:
    if state["inspection_fails"]:
        sys.exit(7)
    print(state["container"]["reference"])
elif args[:2] != ["image", "rm"]:
    raise SystemExit("Unexpected Docker request: " + repr(args))
