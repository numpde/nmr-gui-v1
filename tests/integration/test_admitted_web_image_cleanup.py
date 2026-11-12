"""A publication remains owned by containers using its image or configured name."""
from pathlib import Path
import json
import os
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
IMAGE = "nmr-gui/web:admitted-unit-" + "a" * 40
IMAGE_ID = "sha256:" + "1" * 64


class AdmittedImageCleanupTests(unittest.TestCase):
    def run_cleanup(self, container=None, inspection_fails=False):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            executable = directory / "docker"
            executable.write_text('''#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
state = json.loads(os.environ["DOCKER_STATE"])
with open(os.environ["DOCKER_CALLS"], "a") as log:
    log.write(json.dumps(args) + "\\n")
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
''')
            executable.chmod(0o755)
            calls = directory / "calls.jsonl"
            result = subprocess.run(
                ["sh", str(ROOT / "docker/operations/remove-unused-admitted-web-image.sh")],
                capture_output=True, text=True,
                env={**os.environ, "PATH": f"{directory}:{os.environ['PATH']}",
                     "DOCKER_STATE": json.dumps({"container": container, "inspection_fails": inspection_fails}),
                     "DOCKER_CALLS": str(calls), "EXPECTED_IMAGE": IMAGE, "EXPECTED_IMAGE_ID": IMAGE_ID,
                     "WEB_ADMITTED_REVISION_LABEL": "revision", "WEB_PUBLICATION_LABEL": "publication",
                     "WEB_ADMITTED_IMAGE_PREFIX": "nmr-gui/web:admitted-unit-",
                     "WEB_ADMITTED_IMAGE": IMAGE, "WEB_ADMITTED_REVISION": "a" * 40,
                     "WEB_ADMITTED_IMAGE_ID": IMAGE_ID},
            )
            commands = [json.loads(line) for line in calls.read_text().splitlines()]
            removals = [command for command in commands if command[:2] == ["image", "rm"]]
            return result, removals

    def test_retains_the_consumed_image_under_another_name(self):
        result, removals = self.run_cleanup({"image": IMAGE_ID, "reference": "another:alias"})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(removals, [])

    def test_retains_a_republished_name_still_configured_by_a_container(self):
        result, removals = self.run_cleanup({"image": "sha256:" + "2" * 64, "reference": IMAGE})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(removals, [])

    def test_unrelated_containers_do_not_retain_an_unused_publication(self):
        result, removals = self.run_cleanup({"image": "sha256:" + "2" * 64, "reference": "another:alias"})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(removals, [["image", "rm", "--no-prune", IMAGE]])

    def test_failed_or_incomplete_inspection_never_proves_nonuse(self):
        for failure, reference in [(True, IMAGE), (False, ""), (False, "<no value>")]:
            with self.subTest(failure=failure, reference=reference):
                result, removals = self.run_cleanup(
                    {"image": "sha256:" + "2" * 64, "reference": reference}, inspection_fails=failure)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(removals, [])


if __name__ == "__main__":
    unittest.main()
