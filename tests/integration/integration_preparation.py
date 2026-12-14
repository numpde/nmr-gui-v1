"""Qualify preparation orchestration without fetching or changing live runtimes."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest

ROOT = Path(__file__).resolve().parents[2]
PROBE = ROOT / "tests/integration/fake-preparation-tools.py"
NODE = "docker.io/library/node:fixture@sha256:" + "1" * 64
PYTHON = "docker.io/library/python:fixture@sha256:" + "2" * 64
NGINX = "docker.io/nginxinc/nginx-unprivileged:fixture@sha256:" + "3" * 64


class IntegrationPreparationTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()

        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.state_path = self.root / "state.json"

        self.write_state(images=[], calls=[])
        (self.root / "docker").symlink_to(PROBE)
        self.makefile = self.root / "Makefile"

        self.makefile.write_text(
            f"include {ROOT}/Makefile\n"
            f"override HOST_TOOLS := python3 -I -B {PROBE} host-tools\n"
            f"override LOCAL_DOCKER_LOCK := python3 -I -B {PROBE} lock\n"
            f"override DOCKER_BASE_IMAGE_NODE := {NODE}\n"
            f"override DOCKER_BASE_IMAGE_PYTHON_PROXY := {PYTHON}\n"
            f"override DOCKER_BASE_IMAGE_NGINX := {NGINX}\n"
            f"override NPM_DEPS_BUILD_FINGERPRINT := {'f' * 64}\n"
            f"override NPM_DEPS_BUILD_FROM_PACKAGE_LOCK_RECIPE := python3 -I -B {PROBE} npm-build\n"
            f"override CHECK_API_CONTRACT_GENERATED := python3 -I -B {PROBE} generated-check\n"
            f"ifeq ($(GUI_PREPARATION_FORBID_ACQUISITION),1)\n"
            f"override ENSURE_NPM_DEPS_IMAGE = $(error Acquisition is forbidden during integration startup)\n"
            f"endif\n"
        )

        self.environment = {
            **os.environ,
            "PATH": f"{self.root}:{os.environ['PATH']}",
            "GUI_PREPARATION_STATE": str(self.state_path),
        }

        for name in ("MAKEFLAGS", "MFLAGS", "MAKEOVERRIDES", "MAKEFILES", "GNUMAKEFLAGS"):
            self.environment.pop(name, None)

    def write_state(self, **state):
        self.state_path.write_text(json.dumps(state))

    def state(self):
        return json.loads(self.state_path.read_text())

    def run_make(self, target, *assignments):
        return subprocess.run(
            [
                "make",
                "--no-print-directory",
                "-f",
                str(self.makefile),
                target,
                f"MAKE=make --no-print-directory -f {self.makefile}",
                *assignments,
            ],
            cwd=ROOT,
            env=self.environment,
            text=True,
            capture_output=True,
            timeout=30,
        )

    def acquisitions(self):
        return [
            call
            for call in self.state()["calls"]
            if (call[0] in ("acquire-host-tool", "npm-build")) or (call[:2] == ["docker", "pull"])
        ]

    def test_ci_pulls_only_the_selected_lanes_image_groups(self):
        ci_workflow = (ROOT / ".github/workflows/ci.yml").read_text()
        pull_step = ci_workflow.split("      - name: Pull Docker base images\n", 1)[1]
        run_block = pull_step.partition("\n      - name:")[0].split("        run:", 1)[1]
        pull_script = textwrap.dedent(run_block.partition("\n")[2]) if run_block.strip().startswith("|") else run_block.strip()

        for (validation_target, expected_images) in (
            ("tests", {NODE, PYTHON}),
            ("web/test/runtime", {NODE, PYTHON, NGINX}),
            ("tests/integration-runtime", {NODE, PYTHON, NGINX}),
            ("tests/browser", {NODE, PYTHON, NGINX, "fixture/browser"}),
        ):
            with self.subTest(target=validation_target):
                self.write_state(images=[], calls=[])

                pull_result = subprocess.run(
                    [
                        "bash",
                        "-eu",
                        "-c",
                        'make() { command make --no-print-directory -f "$GUI_TEST_MAKEFILE" DOCKER_BASE_IMAGE_PLAYWRIGHT=fixture/browser "$@"; }\n'
                        + pull_script.replace("${{ matrix.target }}", validation_target),
                    ],
                    cwd=ROOT,
                    env={**self.environment, "GUI_TEST_MAKEFILE": str(self.makefile)},
                    text=True,
                    capture_output=True,
                    timeout=30,
                )

                self.assertEqual(0, pull_result.returncode, pull_result.stderr)
                self.assertEqual(expected_images, set(self.state()["images"]))

    def test_public_lifecycle_forwards_topology_image_and_owner_result(self):
        topologies = json.loads((ROOT / "integration/nmr_edge.v1.json").read_text())["topologies"]

        for topology in topologies:
            for operation in ("check", "status", "down", "up"):
                target = f"integration/{topology}/{operation}"
                inner_target = f"_{target}"

                if operation == "down":
                    inner_target += "-with-runtime-lock"
                elif operation == "up":
                    inner_target += "-with-image-lock" if topology == "web" else "-with-npm-lock"

                for owner_exit in (0, 17):
                    with self.subTest(target=target, owner_exit=owner_exit):
                        self.write_state(images=[], calls=[], adapter_exit=owner_exit)

                        result = self.run_make(
                            target,
                            "DOCKER_CONTEXT=fixture-engine",
                            "WEB_INTEGRATION_IMAGE=fixture/web:admitted"
                        )

                        self.assertEqual(owner_exit == 0, result.returncode == 0, result.stderr)
                        calls = self.state()["calls"]

                        self.assertEqual(1, len(calls), calls)
                        arguments = calls[0]

                        self.assertEqual(["lock", "--context", "fixture-engine"], arguments[:3])
                        self.assertEqual(inner_target, arguments[-1])
                        self.assertIn("--", arguments)
                        self.assertEqual(operation == "up", f"{topology}-runtime" in arguments)
                        self.assertEqual(operation != "up", "--admit-endpoint" in arguments)

                        self.assertEqual(
                            (topology == "web") and (operation in ("check", "status")),
                            "WEB_IMAGE=fixture/web:admitted" in arguments,
                        )

                        if owner_exit:
                            self.assertIn(f"Error {owner_exit}", result.stderr)

    def test_each_topology_prepares_only_its_missing_inputs_and_reuses_a_warm_cache(self):
        for topology in ("dev-local", "dev", "web"):
            with self.subTest(topology=topology):
                self.write_state(images=[], calls=[])
                target = f"integration/{topology}/prepare"
                prepared = self.run_make(target)

                self.assertEqual(0, prepared.returncode, prepared.stderr)
                state = self.state()

                self.assertEqual({NODE, PYTHON, *([NGINX] if topology == "web" else [])}, set(state["images"]))
                self.assertEqual("f" * 64, state["npm_label"])
                self.assertEqual(1, state["calls"].count(["acquire-host-tool"]))
                self.assertEqual(1, state["calls"].count(["npm-build"]))
                self.assertTrue(any((call[:2] == ["lock", "--admit-endpoint"]) for call in state["calls"]))
                self.assertTrue(any((call[:2] == ["lock", "npm-deps"]) for call in state["calls"]))
                state["calls"] = []

                self.write_state(**state)
                warm = self.run_make(target)

                self.assertEqual(0, warm.returncode, warm.stderr)
                self.assertEqual([], self.acquisitions())

    def test_partial_inputs_pull_only_missing_images_and_rebuild_a_stale_dependency(self):
        self.write_state(images=[NODE], calls=[], host_ready=True, npm_label="stale")
        result = self.run_make("integration/web/prepare")

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual({PYTHON, NGINX}, {call[2] for call in self.acquisitions() if call[0] == "docker"})
        self.assertEqual(1, self.state()["calls"].count(["npm-build"]))

    def test_interrupted_preparation_reuses_each_completed_owner_on_the_same_retry(self):
        expected_acquisitions = [
            ["acquire-host-tool"],
            *(
                ["docker", "pull", image]
                for image in (NODE, PYTHON, NGINX)
            ),
            ["npm-build"],
        ]

        for checkpoint in expected_acquisitions:
            with self.subTest(checkpoint=checkpoint):
                self.write_state(images=[], calls=[], interrupt_after=checkpoint)
                interrupted = self.run_make("integration/web/prepare")

                self.assertNotEqual(0, interrupted.returncode)
                state = self.state()

                self.assertEqual(checkpoint, state["calls"][-1])
                completed = self.acquisitions()
                state["calls"] = []

                self.write_state(**state)

                retried = self.run_make("integration/web/prepare")

                self.assertEqual(0, retried.returncode, retried.stderr)
                self.assertCountEqual(expected_acquisitions, completed + self.acquisitions())

                state = self.state()
                state["calls"] = []

                self.write_state(**state)
                warm = self.run_make("integration/web/prepare")

                self.assertEqual(0, warm.returncode, warm.stderr)
                self.assertEqual([], self.acquisitions())

    def test_large_image_inventory_does_not_turn_a_warm_cache_into_acquisition(self):
        images = [
            NODE,
            PYTHON,
            *(
                f"example.test/unrelated-cache-image-{number}:fixture@sha256:{number:064x}"
                for number in range(2048)
            ),
        ]

        self.write_state(images=images, calls=[], host_ready=True, npm_label="f" * 64)
        result = self.run_make("integration/dev/prepare")

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual([], self.acquisitions())

    def test_inventory_failure_cannot_authorize_an_image_pull_or_dependency_build(self):
        self.write_state(images=[], calls=[], host_ready=True, inventory_failure=True)
        result = self.run_make("integration/dev/prepare")

        self.assertNotEqual(0, result.returncode)
        self.assertEqual([], self.acquisitions())

    def test_readiness_requires_the_same_prepared_dependency_as_startup(self):
        for topology in ("dev-local", "dev", "web"):
            for label in (None, "stale", "f" * 64):
                with self.subTest(topology=topology, label=label):
                    self.write_state(images=[NODE, PYTHON, NGINX], calls=[], host_ready=True, npm_label=label)
                    result = self.run_make("guard-integration-npm-deps-inputs", f"NMR_TOPOLOGY={topology}")

                    if label == ("f" * 64):
                        self.assertEqual(0, result.returncode, result.stderr)
                    else:
                        self.assertNotEqual(0, result.returncode)
                        self.assertIn(f"integration/{topology}/prepare", result.stderr)

                    self.assertEqual([], self.acquisitions())

    def test_dependency_receipt_failure_cannot_authorize_a_rebuild(self):
        self.write_state(images=[NODE, PYTHON], calls=[], host_ready=True, npm_label="f" * 64, receipt_failure=True)
        result = self.run_make("integration/dev-local/prepare")

        self.assertNotEqual(0, result.returncode)
        self.assertIn("receipt could not be read", result.stderr)
        self.assertEqual([], self.acquisitions())

    def test_owner_failure_stops_preparation_before_later_effects(self):
        for (failure, images) in (("host_failure", []), ("pull_failure", [])):
            with self.subTest(failure=failure):
                self.write_state(images=images, calls=[], **{failure: True})
                result = self.run_make("integration/web/prepare")

                self.assertNotEqual(0, result.returncode)
                self.assertNotIn(["npm-build"], self.state()["calls"])

                if failure == "host_failure":
                    self.assertFalse(any((call[0] == "docker") for call in self.state()["calls"]))

    def test_unprepared_integration_start_paths_refuse_without_acquisition(self):
        for target in ("integration/dev-local/up", "integration/dev/up", "__integration/web/image/build-from-source"):
            with self.subTest(target=target):
                self.write_state(images=[], calls=[], host_ready=True)
                result = self.run_make(target, "GUI_PREPARATION_FORBID_ACQUISITION=1")

                self.assertNotEqual(0, result.returncode)
                self.assertIn("dependency image is missing or stale", result.stderr)
                self.assertEqual([], self.acquisitions())

    def test_prepared_start_checks_generated_sources_under_the_dependency_lease(self):
        for target in ("integration/dev-local/up", "integration/dev/up", "_integration/web/image/build-from-source"):
            with self.subTest(target=target):
                self.write_state(images=[NODE, PYTHON, NGINX], calls=[], host_ready=True, npm_label="f" * 64)
                result = self.run_make(target, "GUI_PREPARATION_FORBID_ACQUISITION=1")

                self.assertNotEqual(0, result.returncode)
                self.assertIn("Generated API sources are stale", result.stderr)
                calls = self.state()["calls"]
                lease = next(index for (index, call) in enumerate(calls) if call[:2] == ["lock", "npm-deps"])

                self.assertLess(lease, calls.index(["generated-check"]))
                self.assertEqual([], self.acquisitions())


if __name__ == "__main__":
    unittest.main()
