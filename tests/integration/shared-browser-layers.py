"""Compare the common filesystem layers of two already-built browser runners."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys


SHARED_LAYERS = ("operating system", "Node", "Node license", "Chromium and Firefox")
IMAGE_ID = re.compile(r"sha256:[0-9a-f]{64}")


def image_prefix(reference, image):
    if not isinstance(image, dict) or not isinstance(image.get("Id"), str) or not IMAGE_ID.fullmatch(image["Id"]):
        raise ValueError(f"Docker returned no complete image identity for {reference!r}.")
    platform = tuple(image.get(key, "") for key in ("Os", "Architecture", "Variant"))
    if not all(isinstance(value, str) for value in platform) or not all(platform[:2]):
        raise ValueError(f"Docker returned incomplete platform metadata for {reference!r}.")
    rootfs = image.get("RootFS")
    layers = rootfs.get("Layers") if isinstance(rootfs, dict) else None
    if not isinstance(rootfs, dict) or rootfs.get("Type") != "layers" or not isinstance(layers, list) or len(layers) < len(SHARED_LAYERS):
        raise ValueError(f"Image {reference!r} must contain {len(SHARED_LAYERS)} shared filesystem layers: {', '.join(SHARED_LAYERS)}.")
    prefix = layers[:len(SHARED_LAYERS)]
    if not all(isinstance(layer, str) and IMAGE_ID.fullmatch(layer) for layer in prefix):
        raise ValueError(f"Docker returned malformed shared-layer hashes for {reference!r}.")
    return platform, prefix


def check_images(references):
    result = subprocess.run(
        ["docker", "image", "inspect", "--", *references],
        capture_output=True, text=True, timeout=30,
    )
    if result.returncode:
        raise ValueError(f"Cannot inspect browser images {references!r} (Docker exit {result.returncode}): {result.stderr.strip()}")
    try:
        images = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise ValueError(f"Docker returned unreadable image metadata for {references!r}: {error}") from error
    if not isinstance(images, list) or len(images) != 2:
        raise ValueError(f"Docker must return exactly two image records to compare {references!r}.")
    gui, api = [image_prefix(reference, image) for reference, image in zip(references, images)]
    if gui[0] != api[0]:
        raise ValueError(f"Cannot compare browser layers across different platforms: {references[0]!r} uses {gui[0]!r}; {references[1]!r} uses {api[0]!r}.")
    for name, gui_layer, api_layer in zip(SHARED_LAYERS, gui[1], api[1]):
        if gui_layer != api_layer:
            raise ValueError(f"Browser images do not share the {name} layer: {references[0]!r} has {gui_layer}; {references[1]!r} has {api_layer}.")
    return images, gui[1]


def main():
    references = tuple(os.environ.get(name, "") for name in (
        "NMR_GUI_SHARED_BROWSER_IMAGE", "NMR_API_SHARED_BROWSER_IMAGE",
    ))
    if not all(references):
        raise ValueError("Both browser image references are required; run make tests/images/shared-browser-layers with DOCKER_CONTEXT selected.")
    images, layers = check_images(references)
    for reference, image in zip(references, images):
        print(f"{reference}: {image['Id']}")
    for name, layer in zip(SHARED_LAYERS, layers):
        print(f"Shared {name} layer: {layer}")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.TimeoutExpired) as error:
        print(f"Shared browser layer check failed: {error}", file=sys.stderr)
        sys.exit(1)
