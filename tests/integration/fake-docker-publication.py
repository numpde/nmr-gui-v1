#!/usr/bin/env python3
import json
import os
from pathlib import Path
import re
import sys
import time


arguments = sys.argv[1:]
if arguments[:1] == ["fingerprint"]:
    print(os.environ["FAKE_CURRENT_FINGERPRINT"])
    raise SystemExit(0)

state_path = Path(os.environ["FAKE_DOCKER_STATE"])
receipt_label = os.environ["FAKE_RECEIPT_LABEL"]


def load():
    return json.loads(state_path.read_text(encoding="utf-8"))


def save(state):
    temporary = state_path.with_suffix(".tmp")
    temporary.write_text(json.dumps(state, sort_keys=True), encoding="utf-8")
    temporary.replace(state_path)


def resolve(state, reference):
    if reference in state["images"]:
        return reference
    return state["references"].get(reference, "")


state = load()

if arguments[:4] == ["image", "ls", "--no-trunc", "--quiet"]:
    reference = arguments[4]
    if (
        reference == os.environ["FAKE_FINAL_IMAGE"]
        and state.get("tagged")
        and state.get("fault") == "interfere-on-final-lookup"
    ):
        state["references"][reference] = os.environ["FAKE_FOREIGN_ID"]
        state["fault"] = ""
        save(state)
    image_id = state["references"].get(reference, "")
    if image_id:
        print(image_id)
    raise SystemExit(0)

if arguments[:3] == ["image", "inspect", "--format"]:
    template, reference = arguments[3:5]
    image_id = resolve(state, reference)
    if not image_id:
        raise SystemExit(1)
    if template == "{{.Id}}":
        print(image_id)
        raise SystemExit(0)
    match = re.search(r'Labels "([^"]+)"', template)
    if match is None:
        raise SystemExit(2)
    label = match.group(1)
    if (
        reference == os.environ["FAKE_FINAL_IMAGE"]
        and state.get("tagged")
        and state.get("fault") == "wrong-final-receipt"
        and label == receipt_label
    ):
        print("wrong-receipt")
    else:
        print(state["images"][image_id]["labels"].get(label, ""))
    raise SystemExit(0)

if arguments[:2] == ["image", "tag"]:
    source, destination = arguments[2:4]
    source_id = resolve(state, source)
    if not source_id:
        raise SystemExit(1)
    fault = state.get("fault", "")
    if fault == "fail-tag-before-mutation":
        raise SystemExit(9)
    state["references"][destination] = source_id
    state["tagged"] = True
    state.setdefault("events", []).append("tagged")
    if fault == "block-after-tag":
        state["fault"] = ""
    save(state)
    if fault == "mutate-then-fail-tag":
        raise SystemExit(9)
    if fault == "block-after-tag":
        while True:
            time.sleep(1)
    raise SystemExit(0)

if arguments[:2] == ["image", "rm"]:
    assert arguments[2] == "--no-prune", arguments
    reference = arguments[3]
    if (
        reference == os.environ["FAKE_CANDIDATE_IMAGE"]
        and state.get("fault") == "block-candidate-removal"
    ):
        state.setdefault("events", []).append("candidate-removal")
        save(state)
        while True:
            time.sleep(1)
    if (
        reference == os.environ["FAKE_CANDIDATE_IMAGE"]
        and state.get("fault") == "fail-candidate-removal"
    ):
        raise SystemExit(9)
    if reference not in state["references"]:
        raise SystemExit(1)
    del state["references"][reference]
    save(state)
    print(reference)
    raise SystemExit(0)

raise SystemExit(2)
