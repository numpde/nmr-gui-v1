from __future__ import annotations

import importlib.util
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("image_cleanup", ROOT / "docker/operations/image_cleanup.py")
cleanup = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = cleanup
spec.loader.exec_module(cleanup)

WEB = "nmr-gui/web:admitted-checkout-"
CANDIDATE = "nmr-gui/web:candidate-checkout-"
DEPS = "nmr-gui/npm-deps:inputs-"
BUILDING = "nmr-gui/npm-deps:building-"
HEAD = "a" * 40
ENV = {
    "DOCKER_HOST": "unix:///test/docker.sock",
    "NMR_GUI_DOCKER_ENDPOINT_ID": "e" * 64,
    "WEB_ADMITTED_IMAGE_PREFIX": WEB,
    "WEB_CANDIDATE_IMAGE_PREFIX": CANDIDATE,
    "WEB_ADMITTED_REVISION_LABEL": "revision",
    "WEB_PUBLICATION_LABEL": "publication",
    "NPM_DEPS_IMAGE_PREFIX": DEPS,
    "NPM_DEPS_CANDIDATE_IMAGE_PREFIX": BUILDING,
    "NPM_DEPS_CURRENT_IMAGE": DEPS + "f" * 64,
    "NPM_DEPS_BUILD_FINGERPRINT_LABEL": "fingerprint",
}


def web(number, created=None, *, candidate=False):
    revision = f"{number:040x}"
    ref = CANDIDATE + str(number) if candidate else WEB + revision
    return {
        "Id": f"sha256:{number:064x}", "Created": created or f"2026-01-{number:02d}T00:00:00Z",
        "RepoTags": [ref], "RepoDigests": [],
        "Config": {"Labels": {"revision": revision, "publication": WEB + revision}},
    }


class Engine:
    def __init__(self, *images):
        self.images = {image["Id"]: image for image in images}
        self.containers = {}
        self.daemon = "daemon-one"
        self.calls = []
        self.fail_remove = False
        self.pretend_remove = False
        self.fail_second_remove = None
        self.change_daemon_on_removal = False

    def __call__(self, *args):
        self.calls.append(args)
        if args[0] == "info":
            return json.dumps(self.daemon)
        if args[:2] == ("image", "ls"):
            if "--filter" not in args:
                return "\n".join(self.images)
            prefix = args[args.index("--filter") + 1].removeprefix("reference=").removesuffix("*")
            return "\n".join(tag for image in self.images.values() for tag in image["RepoTags"] if tag.startswith(prefix))
        if args[:2] == ("image", "inspect"):
            ref = args[2]
            return json.dumps([next(image for image in self.images.values() if ref == image["Id"] or ref in image["RepoTags"])])
        if args[:2] == ("container", "ls"):
            assert "--all" in args
            return "\n".join(self.containers)
        if args[:2] == ("container", "inspect"):
            return json.dumps([{"Id": key, "Image": self.containers[key]} for key in args[2:]])
        if args[:2] == ("image", "rm"):
            assert args[2] == "--no-prune" and len(args) == 4
            if self.fail_second_remove is not None and len([call for call in self.calls if call[:2] == ("image", "rm")]) == 2:
                raise self.fail_second_remove
            if self.fail_remove:
                raise cleanup.CleanupError("Fixture removal failed")
            if not self.pretend_remove:
                del self.images[args[3]]
            if self.change_daemon_on_removal:
                self.daemon = "replacement-daemon"
            return ""
        raise AssertionError(args)


class ImageCleanupTests(unittest.TestCase):
    def setUp(self):
        self.policy = cleanup.Policy.from_environment(ROOT, HEAD, ENV)

    def test_preview_protects_head_newest_two_and_all_container_images(self):
        head = web(1)
        head["RepoTags"] = [WEB + HEAD]
        head["Config"]["Labels"] = {"revision": HEAD, "publication": WEB + HEAD}
        engine = Engine(head, web(2), web(3), web(4), web(5))
        engine.containers = {"b" * 64: web(2)["Id"]}
        plan = cleanup.plan(self.policy, engine)
        actions = {row["id"]: row["action"] for row in plan["images"]}
        self.assertEqual([web(3)["Id"]], [key for key, action in actions.items() if action == "remove"])
        self.assertFalse(any(call[:2] == ("image", "rm") for call in engine.calls))

    def test_creation_order_preserves_nanoseconds_and_ref_ties(self):
        engine = Engine(web(1, "2026-01-01T00:00:00Z"), web(2, "2026-01-01T00:00:00.000000001Z"),
                        web(3, "2026-01-01T00:00:00.000000002Z"), web(4, "2026-01-01T00:00:00.000000002Z"))
        plan = cleanup.plan(self.policy, engine)
        kept = {row["id"] for row in plan["images"] if "newest-publication" in row["reasons"]}
        self.assertEqual(kept, {web(3)["Id"], web(4)["Id"]})

    def test_docker_timezone_offsets_are_ordered_by_instant_not_wall_clock(self):
        engine = Engine(web(1, "2026-01-01T03:00:00.000000001+03:00"),
                        web(2, "2026-01-01T00:00:00.000000002Z"),
                        web(3, "2025-12-31T19:00:00.000000003-05:00"),
                        web(4, "2026-01-01T09:00:00.000000003+09:00"))
        plan = cleanup.plan(self.policy, engine)
        kept = {row["id"] for row in plan["images"] if "newest-publication" in row["reasons"]}
        self.assertEqual(kept, {web(3)["Id"], web(4)["Id"]})

    def test_candidates_obey_container_shared_tag_and_digest_protection(self):
        images = [web(n, candidate=True) for n in range(1, 5)]
        images[1]["RepoTags"].append("another-repo:retained")
        images[2]["RepoDigests"] = ["example.test/gui@sha256:" + "d" * 64]
        engine = Engine(*images)
        engine.containers = {"c" * 64: images[0]["Id"]}
        plan = cleanup.plan(self.policy, engine)
        self.assertEqual([images[3]["Id"]], [row["id"] for row in plan["images"] if row["action"] == "remove"])

    def test_current_dependency_publication_and_its_candidate_alias_are_retained(self):
        image = web(1, candidate=True)
        image["RepoTags"] = [ENV["NPM_DEPS_CURRENT_IMAGE"], BUILDING + "f" * 64 + "-123"]
        image["Config"]["Labels"] = {"fingerprint": "f" * 64}
        plan = cleanup.plan(self.policy, Engine(image))
        self.assertTrue(all(row["action"] == "retain" for row in plan["images"]))

    def test_bad_receipt_admission_finishes_before_any_removal(self):
        engine = Engine(web(1, candidate=True), web(2))
        engine.images[web(2)["Id"]]["Config"]["Labels"]["publication"] = "wrong"
        with self.assertRaises(cleanup.CleanupError):
            cleanup.plan(self.policy, engine)
        self.assertFalse(any(call[:2] == ("image", "rm") for call in engine.calls))

    def test_apply_removes_only_the_freshly_reviewed_plan_without_pruning_parents(self):
        engine = Engine(web(1, candidate=True), web(2), web(3))
        reviewed = cleanup.plan(self.policy, engine)
        result = cleanup.apply(self.policy, reviewed, engine)
        self.assertEqual(result["removed"], [web(1, candidate=True)["RepoTags"][0]])
        self.assertEqual([call for call in engine.calls if call[:2] == ("image", "rm")],
                         [("image", "rm", "--no-prune", web(1)["Id"])])

    def test_stale_plan_is_rejected_before_any_mutation(self):
        for change in ("daemon", "container", "tags", "created", "extra-field", "boolean-version"):
            with self.subTest(change=change):
                engine = Engine(web(1, candidate=True))
                reviewed = cleanup.plan(self.policy, engine)
                if change == "daemon": engine.daemon = "another-daemon"
                elif change == "container": engine.containers["d" * 64] = web(1)["Id"]
                elif change == "tags": engine.images[web(1)["Id"]]["RepoTags"].append("foreign:tag")
                elif change == "created": engine.images[web(1)["Id"]]["Created"] = "2026-01-02T00:00:00Z"
                elif change == "extra-field": reviewed["unexpected"] = True
                else: reviewed["retain_newest"] = True
                with self.assertRaisesRegex(cleanup.CleanupError, "preview"):
                    cleanup.apply(self.policy, reviewed, engine)
                self.assertFalse(any(call[:2] == ("image", "rm") for call in engine.calls))

    def test_failed_or_unproven_removal_stops_the_remaining_plan(self):
        for failure in ("error", "no-effect"):
            with self.subTest(failure=failure):
                engine = Engine(web(1, candidate=True), web(2, candidate=True))
                reviewed = cleanup.plan(self.policy, engine)
                engine.fail_remove = failure == "error"
                engine.pretend_remove = failure == "no-effect"
                with self.assertRaisesRegex(cleanup.CleanupError, "stopped"):
                    cleanup.apply(self.policy, reviewed, engine)
                self.assertEqual(len([call for call in engine.calls if call[:2] == ("image", "rm")]), 1)

    def test_saved_plan_rejects_duplicate_object_keys(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "reviewed.json"
            path.write_text('{"contract":"first","contract":"last"}')
            with self.assertRaises(cleanup.CleanupError):
                cleanup.read_plan(path)

    def test_saved_plan_limit_counts_encoded_bytes(self):
        byte_limit = 128

        with tempfile.TemporaryDirectory() as directory, patch.object(cleanup, "MAX_PREVIEW_BYTES", byte_limit):
            path = Path(directory) / "reviewed.json"

            for character in ("x", "é", "𐍈"):
                with self.subTest(character=character):
                    (prefix, suffix) = (b'{"value":"', b'"}')
                    count = (byte_limit - len(prefix + suffix)) // len(character.encode("utf-8"))
                    payload = prefix + character.encode("utf-8") * count + suffix

                    path.write_bytes(payload)
                    self.assertEqual(len(cleanup.read_plan(path)["value"]), count)
                    path.write_bytes(payload[: -len(suffix)] + character.encode("utf-8") + suffix)

                    with self.assertRaisesRegex(cleanup.CleanupError, "exceeds 8 MiB"):
                        cleanup.read_plan(path)

    def test_oversized_preview_is_rejected_before_engine_inventory(self):
        engine = Engine(web(1, candidate=True))

        with tempfile.TemporaryDirectory() as directory, patch.object(cleanup, "MAX_PREVIEW_BYTES", 128):
            path = Path(directory) / "reviewed.json"

            path.write_bytes(b'{"value":"' + "é".encode("utf-8") * 64 + b'"}')
            (status, output, errors) = self.cli(["apply", "--plan", str(path)], engine)

        self.assertEqual(status, 2)
        self.assertEqual(output, "")
        self.assertIn("exceeds 8 MiB", errors)
        self.assertEqual(engine.calls, [])

    def test_later_os_failure_preserves_confirmed_removals(self):
        engine = Engine(web(1, candidate=True), web(2, candidate=True))
        reviewed = cleanup.plan(self.policy, engine)
        engine.fail_second_remove = OSError("Fixture Docker process unavailable")
        with self.assertRaises(cleanup.CleanupIncomplete) as caught:
            cleanup.apply(self.policy, reviewed, engine)
        self.assertEqual(caught.exception.removed, [web(1, candidate=True)["RepoTags"][0]])

    def test_daemon_replacement_cannot_prove_image_removal(self):
        engine = Engine(web(1, candidate=True))
        reviewed = cleanup.plan(self.policy, engine)
        engine.change_daemon_on_removal = True
        with self.assertRaises(cleanup.CleanupIncomplete) as caught:
            cleanup.apply(self.policy, reviewed, engine)
        self.assertEqual(caught.exception.removed, [])

    def test_preview_rejects_daemon_replacement_during_inventory(self):
        engine = Engine(web(1))
        def replacing(*args):
            if args[:2] == ("container", "ls"):
                engine.daemon = "replacement-daemon"
            return engine(*args)
        with self.assertRaisesRegex(cleanup.CleanupError, "daemon changed"):
            cleanup.plan(self.policy, replacing)

    def cli(self, arguments, engine):
        output, errors = io.StringIO(), io.StringIO()
        def run(argv, **options):
            self.assertEqual(argv[0], "docker")
            return cleanup.subprocess.CompletedProcess(argv, 0, engine(*argv[1:]), "")
        with patch.dict(cleanup.os.environ, ENV, clear=True), \
                patch.object(cleanup.sys, "argv", ["image_cleanup.py", *arguments]), \
                patch.object(cleanup.subprocess, "check_output", return_value=HEAD), \
                patch.object(cleanup.subprocess, "run", side_effect=run), \
                redirect_stdout(output), redirect_stderr(errors):
            status = cleanup.main()
        return status, output.getvalue(), errors.getvalue()

    def test_cli_preview_is_one_json_document_without_side_effects(self):
        engine = Engine(web(1, candidate=True))
        status, output, errors = self.cli(["preview"], engine)
        self.assertEqual(status, 0, errors)
        self.assertEqual(json.loads(output)["contract"], "nmr.image-cleanup.v1")
        self.assertEqual(json.loads(output)["component"], "gui")
        self.assertEqual(errors, "")
        self.assertFalse(any(call[:2] == ("image", "rm") for call in engine.calls))

    def test_cli_incomplete_apply_reports_only_confirmed_removals_on_stderr(self):
        engine = Engine(web(1, candidate=True), web(2, candidate=True))
        reviewed = cleanup.plan(self.policy, engine)
        engine.fail_second_remove = OSError("Fixture Docker unavailable")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "reviewed plan.json"
            path.write_text(json.dumps(reviewed))
            status, output, errors = self.cli(["apply", "--plan", str(path)], engine)
        self.assertEqual(status, 2)
        self.assertEqual(output, "")
        report = json.loads(errors.splitlines()[0])
        self.assertEqual(report, {"contract": "nmr.image-cleanup.v1", "component": "gui", "state": "incomplete",
                                  "removed": [web(1, candidate=True)["RepoTags"][0]]})

    def test_cancelled_apply_preserves_confirmed_removals_and_signal_status(self):
        engine = Engine(web(1, candidate=True), web(2, candidate=True))
        reviewed = cleanup.plan(self.policy, engine)
        engine.fail_second_remove = cleanup.CleanupCancelled(15)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "reviewed.json"
            path.write_text(json.dumps(reviewed))
            status, output, errors = self.cli(["apply", "--plan", str(path)], engine)
        self.assertEqual(status, 143)
        self.assertEqual(output, "")
        self.assertEqual(json.loads(errors.splitlines()[0])["removed"], [web(1, candidate=True)["RepoTags"][0]])


if __name__ == "__main__":
    unittest.main()
