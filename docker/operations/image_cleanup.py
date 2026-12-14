#!/usr/bin/env python3
"""Preview and apply one checkout's image retention policy on a pinned engine.

The Make entrypoint holds the web-image and npm-deps locks for the whole call.
External Docker clients do not share those locks; immediate reinspection and
non-forced removal limit that residual race without claiming engine atomicity.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys


MAX_PREVIEW_BYTES = 8 * 1024 * 1024


class CleanupError(Exception):
    """Cleanup cannot establish ownership, freshness, or completed removal."""


class CleanupIncomplete(CleanupError):
    """Preserve confirmed effects when an admitted apply cannot finish."""

    def __init__(self, message, removed, status=2):
        super().__init__(message)
        self.removed = list(removed)
        self.status = status


class CleanupCancelled(CleanupError):
    """Preserve signal exit status through an interrupted Docker operation."""

    def __init__(self, signum):
        super().__init__(f"Image cleanup was cancelled by signal {signum}.")
        self.status = 128 + signum


def cancel(signum, _frame):
    raise CleanupCancelled(signum)


def docker(*args: str) -> str:
    result = subprocess.run(["docker", *args], text=True, capture_output=True)
    if result.returncode:
        raise CleanupError(f"Docker {' '.join(args[:2])} failed (exit {result.returncode}); no absence was inferred.")
    return result.stdout


def hex_value(value: object, length: int) -> bool:
    return isinstance(value, str) and re.fullmatch(f"[0-9a-f]{{{length}}}", value) is not None


def image_id(value: object) -> bool:
    return isinstance(value, str) and value.startswith("sha256:") and hex_value(value[7:], 64)


def created_key(value: str):
    match = re.fullmatch(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)", value)
    if match is None:
        raise CleanupError("Image creation time is not a Docker RFC3339 timestamp.")
    try:
        offset = match[3]
        if offset != "Z" and (int(offset[1:3]) > 23 or int(offset[4:6]) > 59):
            raise ValueError("Invalid timezone offset")
        instant = datetime.fromisoformat(match[1] + offset.replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError as error:
        raise CleanupError("Image creation time is invalid.") from error
    return instant, (match[2] or "").ljust(9, "0")


@dataclass(frozen=True)
class Policy:
    repository: str
    revision: str
    settings: dict[str, str]

    @classmethod
    def from_environment(cls, repository: Path, revision: str, environment):
        names = (
            "DOCKER_HOST", "NMR_GUI_DOCKER_ENDPOINT_ID",
            "WEB_ADMITTED_IMAGE_PREFIX", "WEB_CANDIDATE_IMAGE_PREFIX",
            "WEB_ADMITTED_REVISION_LABEL", "WEB_PUBLICATION_LABEL",
            "NPM_DEPS_IMAGE_PREFIX", "NPM_DEPS_CANDIDATE_IMAGE_PREFIX",
            "NPM_DEPS_CURRENT_IMAGE", "NPM_DEPS_BUILD_FINGERPRINT_LABEL",
        )
        settings = {name: environment.get(name, "") for name in names}
        if any(not value or "\n" in value for value in settings.values()):
            raise CleanupError("Image cleanup requires the complete pinned engine and image policy from Make.")
        if not settings["DOCKER_HOST"].startswith("unix://") or not hex_value(settings["NMR_GUI_DOCKER_ENDPOINT_ID"], 64):
            raise CleanupError("Image cleanup requires a pinned local Docker endpoint.")
        if not hex_value(revision, 40):
            raise CleanupError("Image cleanup requires a committed checkout revision.")
        prefixes = [settings[name] for name in names if name.endswith("_PREFIX")]
        if any(a.startswith(b) for a in prefixes for b in prefixes if a != b) or len(set(prefixes)) != len(prefixes):
            raise CleanupError("Image cleanup ownership namespaces overlap.")
        current = settings["NPM_DEPS_CURRENT_IMAGE"]
        if not current.startswith(settings["NPM_DEPS_IMAGE_PREFIX"]) or not hex_value(current.removeprefix(settings["NPM_DEPS_IMAGE_PREFIX"]), 64):
            raise CleanupError("Current dependency publication has no canonical fingerprint.")
        return cls(str(repository.resolve()), revision, settings)


def container_images(engine):
    ids = engine("container", "ls", "--all", "--quiet", "--no-trunc").split()
    if not all(hex_value(ident, 64) for ident in ids) or len(ids) != len(set(ids)):
        raise CleanupError("Docker returned an invalid container inventory.")
    if not ids:
        return {}
    rows = json.loads(engine("container", "inspect", *ids))
    if not isinstance(rows, list) or len(rows) != len(ids):
        raise CleanupError("Docker returned an incomplete container inventory.")
    used = {}
    found = []
    for row in rows:
        if not isinstance(row, dict) or row.get("Id") not in ids or not image_id(row.get("Image")):
            raise CleanupError("Docker returned invalid container image ownership.")
        found.append(row["Id"])
        used.setdefault(row["Image"], []).append(row["Id"])
    if sorted(found) != sorted(ids):
        raise CleanupError("Docker returned inconsistent container identities.")
    return {ident: sorted(containers) for ident, containers in used.items()}


def inspect_image(policy, reference, engine):
    settings = policy.settings
    rows = json.loads(engine("image", "inspect", reference))
    if not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict):
        raise CleanupError("Docker returned an invalid image inspection.")
    image = rows[0]
    tags, digests = image.get("RepoTags"), image.get("RepoDigests")
    config = image.get("Config")
    labels = config.get("Labels") if isinstance(config, dict) else None
    if not image_id(image.get("Id")) or not isinstance(image.get("Created"), str) or not isinstance(labels, dict):
        raise CleanupError(f"Image {reference!r} has incomplete identity metadata.")
    if not isinstance(tags, list) or not all(isinstance(tag, str) and tag for tag in tags) or reference not in tags:
        raise CleanupError(f"Image {reference!r} has inconsistent tag ownership.")
    if not isinstance(digests, list) or not all(isinstance(digest, str) and digest for digest in digests):
        raise CleanupError(f"Image {reference!r} has invalid digest ownership.")
    created_key(image["Created"])
    if reference.startswith(settings["WEB_ADMITTED_IMAGE_PREFIX"]) or reference.startswith(settings["WEB_CANDIDATE_IMAGE_PREFIX"]):
        revision = labels.get(settings["WEB_ADMITTED_REVISION_LABEL"])
        publication = settings["WEB_ADMITTED_IMAGE_PREFIX"] + str(revision)
        kind = "web-publication" if reference.startswith(settings["WEB_ADMITTED_IMAGE_PREFIX"]) else "web-candidate"
        if not hex_value(revision, 40) or labels.get(settings["WEB_PUBLICATION_LABEL"]) != publication or (kind == "web-publication" and reference != publication):
            raise CleanupError(f"Image {reference!r} has no coherent publication receipt.")
    else:
        candidate = reference.startswith(settings["NPM_DEPS_CANDIDATE_IMAGE_PREFIX"])
        prefix = settings["NPM_DEPS_CANDIDATE_IMAGE_PREFIX"] if candidate else settings["NPM_DEPS_IMAGE_PREFIX"]
        if not reference.startswith(prefix):
            raise CleanupError(f"Docker returned out-of-namespace image {reference!r}.")
        suffix = reference.removeprefix(prefix)
        revision, separator, transaction = suffix.partition("-") if candidate else (suffix, "", "")
        if not hex_value(revision, 64) or (candidate and (not separator or not transaction.isascii() or not transaction.isdecimal())) or labels.get(settings["NPM_DEPS_BUILD_FINGERPRINT_LABEL"]) != revision:
            raise CleanupError(f"Image {reference!r} has no coherent dependency fingerprint receipt.")
        kind = "dependency-candidate" if candidate else "dependency-publication"
    return {"id": image["Id"], "reference": reference, "kind": kind, "revision": revision,
            "created": image["Created"], "tags": sorted(tags), "digests": sorted(digests)}


def daemon_id(engine):
    value = json.loads(engine("info", "--format", "{{json .ID}}"))
    if not isinstance(value, str) or not value.strip():
        raise CleanupError("Docker returned no daemon identity.")
    return value


def plan(policy: Policy, engine=docker):
    identity = daemon_id(engine)
    references = set()
    for name, prefix in policy.settings.items():
        if name.endswith("_PREFIX"):
            incoming = engine("image", "ls", "--filter", f"reference={prefix}*", "--format", "{{.Repository}}:{{.Tag}}").splitlines()
            if any(not ref.startswith(prefix) for ref in incoming):
                raise CleanupError("Docker returned an out-of-namespace image inventory.")
            references.update(incoming)
    images = [inspect_image(policy, ref, engine) for ref in sorted(references)]
    used = container_images(engine)
    newest = sorted((image for image in images if image["kind"] == "web-publication"),
                    key=lambda image: (created_key(image["created"]), image["reference"]), reverse=True)[:2]
    retained = {image["id"] for image in newest}
    current_web = policy.settings["WEB_ADMITTED_IMAGE_PREFIX"] + policy.revision
    for image in images:
        reasons = []
        if image["reference"] == current_web: reasons.append("current-checkout")
        if image["id"] in retained: reasons.append("newest-publication")
        if image["reference"] == policy.settings["NPM_DEPS_CURRENT_IMAGE"]: reasons.append("current-dependencies")
        image["containers"] = used.get(image["id"], [])
        if image["containers"]: reasons.append("container-image")
        if len(image["tags"]) > 1: reasons.append("shared-tags")
        if image["digests"]: reasons.append("repository-digest")
        image.update(action="retain" if reasons else "remove", reasons=reasons)
    if daemon_id(engine) != identity:
        raise CleanupError("Docker daemon changed during cleanup preview.")
    return {"contract": "nmr.image-cleanup.v1", "component": "gui", "endpoint": policy.settings["DOCKER_HOST"],
            "endpoint_id": policy.settings["NMR_GUI_DOCKER_ENDPOINT_ID"], "daemon_id": identity,
            "repository": policy.repository, "revision": policy.revision, "retain_newest": 2,
            "current_dependencies": policy.settings["NPM_DEPS_CURRENT_IMAGE"], "images": images}


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def apply(policy, reviewed, engine=docker):
    fresh = plan(policy, engine)
    if canonical(reviewed) != canonical(fresh):
        raise CleanupError("Cleanup state differs from the saved preview; create and review a new preview.")
    removed = []
    try:
        for image in fresh["images"]:
            if image["action"] != "remove": continue
            current = inspect_image(policy, image["reference"], engine)
            expected = {name: image[name] for name in current}
            if current != expected or daemon_id(engine) != fresh["daemon_id"] or image["id"] in container_images(engine):
                raise CleanupError("The admitted image or its container use changed; create a new preview.")
            engine("image", "rm", "--no-prune", image["id"])
            remaining = engine("image", "ls", "--all", "--no-trunc", "--quiet").split()
            if not all(image_id(ident) for ident in remaining) or image["id"] in remaining:
                raise CleanupError("Docker did not prove that the selected image disappeared.")
            if daemon_id(engine) != fresh["daemon_id"]:
                raise CleanupError("Docker daemon changed while verifying removal.")
            removed.append(image["reference"])
        if daemon_id(engine) != fresh["daemon_id"]:
            raise CleanupError("Docker daemon changed before cleanup completion.")
    except (CleanupError, ValueError, OSError) as error:
        raise CleanupIncomplete(f"Image cleanup stopped: {error}", removed,
                                error.status if isinstance(error, CleanupCancelled) else 2) from error
    return {"contract": "nmr.image-cleanup.v1", "component": "gui", "state": "complete", "removed": removed}


def read_plan(path):
    def unique_object(pairs):
        result = {}
        for key, value in pairs:
            if key in result: raise CleanupError("Saved cleanup preview contains duplicate object keys.")
            result[key] = value
        return result
    with Path(path).open("rb") as source:
        content = source.read(MAX_PREVIEW_BYTES + 1)
    if len(content) > MAX_PREVIEW_BYTES:
        raise CleanupError("Saved cleanup preview exceeds 8 MiB.")
    return json.loads(content.decode("utf-8"), object_pairs_hook=unique_object)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("preview", "apply"))
    parser.add_argument("--plan", type=Path)
    args = parser.parse_args()
    try:
        if args.operation == "apply" and args.plan is None:
            raise CleanupError("Apply requires CLEANUP_PLAN naming the saved, reviewed JSON preview.")
        repository = Path(__file__).resolve().parents[2]
        revision = subprocess.check_output(["git", "-C", str(repository), "rev-parse", "HEAD"], text=True).strip()
        policy = Policy.from_environment(repository, revision, os.environ)
        result = plan(policy) if args.operation == "preview" else apply(policy, read_plan(args.plan))
        print(json.dumps(result, sort_keys=True))
    except (CleanupError, OSError, ValueError, subprocess.CalledProcessError) as error:
        if isinstance(error, CleanupIncomplete):
            print(json.dumps({"contract": "nmr.image-cleanup.v1", "component": "gui", "state": "incomplete", "removed": error.removed}), file=sys.stderr)
        print(f"Image cleanup failed: {error}", file=sys.stderr)
        return error.status if isinstance(error, (CleanupCancelled, CleanupIncomplete)) else 2
    return 0


if __name__ == "__main__":
    signal.signal(signal.SIGINT, cancel)
    signal.signal(signal.SIGTERM, cancel)
    raise SystemExit(main())
