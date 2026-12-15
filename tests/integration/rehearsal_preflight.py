"""Host-operator regressions for Git checkout and rehearsal cleanup ownership."""
from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
import shlex
import signal
import sys
import time
import subprocess
import tempfile
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = Path("tests/integration/rehearse-runtime.sh")
REHEARSAL = REPO_ROOT / SCRIPT
TOOLS = REPO_ROOT / "tests/integration/fake-rehearsal-tools.py"


class RehearsalPreflightTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.checkout = self.root / "operator checkout"
        self.checkout.mkdir()
        self.scratch = self.checkout / "tmp"
        self.scratch.mkdir()
        (self.checkout / ".gitignore").write_text("tmp/\n")
        self.external_scratch = self.root / "external-temp"
        self.external_scratch.mkdir()
        self.calls = self.root / "calls.jsonl"
        self.real_git = shutil.which("git")
        self.assertIsNotNone(self.real_git)
        self.environment = {
            **os.environ,
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
            "DOCKER_CONTEXT": "rehearsal-fixture",
            "API_CONTRACT_ROOT": str(self.root / "missing-contracts"),
            "TMPDIR": str(self.external_scratch),
            "REHEARSAL_REAL_GIT": self.real_git,
            "REHEARSAL_REAL_RM": shutil.which("rm"),
            "REHEARSAL_CALL_LOG": str(self.calls),
            "REHEARSAL_NETWORK_STATE": str(self.root / "network.json"),
        }
        target = self.checkout / SCRIPT
        target.parent.mkdir(parents=True)
        shutil.copyfile(REHEARSAL, target)
        self.git("init", "--quiet")
        self.git("add", ".")
        self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
                 "commit", "--quiet", "-m", "Fixture source")
        tools = self.root / "bin"
        tools.mkdir()
        for name in ("git", "make", "docker", "rm"):
            (tools / name).symlink_to(TOOLS)
        self.environment["PATH"] = f"{tools}:{os.environ['PATH']}"

    def git(self, *arguments: str) -> None:
        subprocess.run([self.real_git, *arguments], cwd=self.checkout,
                       env=self.environment, check=True, capture_output=True)

    def run_rehearsal(self, **environment: str) -> subprocess.CompletedProcess[str]:
        external_before = sorted(self.external_scratch.iterdir())

        result = subprocess.run(
            ["sh", "-c", 'export REHEARSAL_CONTROLLER_PID=$$; exec sh "$1"', "rehearsal-fixture", str(SCRIPT)],
            cwd=self.checkout,
            env={**self.environment, **environment},
            text=True,
            capture_output=True,
            timeout=20,
        )

        self.assertEqual(sorted(self.external_scratch.iterdir()), external_before)
        self.assertNotIn("Traceback (most recent call last)", result.stderr)

        return result

    def recorded(self) -> list[dict]:
        if not self.calls.exists():
            return []
        return [json.loads(line) for line in self.calls.read_text().splitlines()]

    def runtime_calls(self) -> list[dict]:
        return [call for call in self.recorded() if call["tool"] == "docker" or any(
            argument.endswith(("/up", "/down")) for argument in call["args"])]

    def test_interrupted_controller_retires_its_detached_startup_command(self) -> None:
        for phase in ("waiting", "launch"):
            for interruption in (signal.SIGINT, signal.SIGTERM):
                with self.subTest(phase=phase, signal=interruption):
                    pid_file = self.root / "startup.pid"

                    startup_code = (
                        f"import os,time; from pathlib import Path; "
                        f"Path({str(pid_file)!r}).write_text(str(os.getpid())); time.sleep(60)"
                    )

                    controller_command = [
                        sys.executable,
                        "-I",
                        "-B",
                        str(REPO_ROOT / "tests/integration/interrupt-vite-startup.py"),
                        "controller-fixture",
                        sys.executable,
                        "-c",
                        startup_code,
                    ]

                    if phase == "launch":
                        launch_probe = (
                            f"import os,runpy,subprocess,sys\n"
                            f"from pathlib import Path\n"
                            f"original_launch = subprocess.Popen\n"
                            f"def interrupt_launch(*args, **kwargs):\n"
                            f"    child = original_launch(*args, **kwargs)\n"
                            f"    Path({str(pid_file)!r}).write_text(str(child.pid))\n"
                            f"    os.kill(os.getpid(), {int(interruption)})\n"
                            f"    return child\n"
                            f"subprocess.Popen = interrupt_launch\n"
                            f"sys.argv = {controller_command[3:]!r}\n"
                            f"runpy.run_path(sys.argv[0], run_name='__main__')\n"
                        )

                        controller_command = [sys.executable, "-I", "-B", "-c", launch_probe]

                    controller = subprocess.Popen(
                        controller_command,
                        cwd=self.checkout,
                        env=self.environment,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )

                    startup_pid = None

                    try:
                        deadline = time.monotonic() + 5

                        while time.monotonic() < deadline:
                            if pid_file.exists() and (pid_text := pid_file.read_text()):
                                startup_pid = int(pid_text)

                                break

                            time.sleep(0.02)

                        self.assertIsNotNone(startup_pid)

                        if phase == "waiting":
                            controller.send_signal(interruption)

                        controller.wait(timeout=10)
                        expected_status = -signal.SIGINT if interruption == signal.SIGINT else 128 + interruption

                        self.assertEqual(controller.returncode, expected_status)

                        with self.assertRaises(ProcessLookupError):
                            os.killpg(startup_pid, 0)
                    finally:
                        if controller.poll() is None:
                            controller.terminate()

                            try:
                                controller.wait(timeout=10)
                            except subprocess.TimeoutExpired:
                                controller.kill()
                                controller.wait(timeout=5)

                        if (startup_pid is None) and pid_file.exists() and (pid_text := pid_file.read_text()):
                            startup_pid = int(pid_text)

                        if startup_pid is not None:
                            try:
                                os.killpg(startup_pid, signal.SIGKILL)
                            except ProcessLookupError:
                                pass

                        pid_file.unlink(missing_ok=True)

    def test_each_topology_prepares_before_admission_and_stops_on_preparation_failure(self) -> None:
        contracts = self.root / "contracts"

        for directory in ("public/openapi", "security/user_private_signing_schema"):
            (contracts / directory).mkdir(parents=True)

        (contracts / "public/openapi/openapi.v1.json").write_text("{}")
        (contracts / "security/user_private_signing_schema/schema.json").write_text("{}")
        topologies = json.loads((REPO_ROOT / "integration/nmr_edge.v1.json").read_text())["topologies"]

        for preparation_status in (0, 23):
            with self.subTest(preparation_status=preparation_status):
                self.calls.unlink(missing_ok=True)

                result = self.run_rehearsal(
                    API_CONTRACT_ROOT=str(contracts),
                    REHEARSAL_FAIL_PREPARATION=str(preparation_status),
                    NMR_TOPOLOGY="dev-local",
                )

                calls = [call for call in self.recorded() if call["tool"] == "make"]
                prepare_calls = [call for call in calls if any(arg.endswith("/prepare") for arg in call["args"])]

                self.assertEqual(len(prepare_calls), 1 if preparation_status else len(topologies))

                if preparation_status:
                    self.assertEqual(result.returncode, preparation_status)
                    self.assertFalse(any(arg.endswith(("/check", "/up")) for call in calls for arg in call["args"]))
                else:
                    for topology in topologies:
                        prepared = next(
                            i
                            for (i, call) in enumerate(calls)
                            if f"integration/{topology}/prepare" in call["args"]
                        )

                        admitted = next(
                            i
                            for (i, call) in enumerate(calls)
                            if f"integration/{topology}/check" in call["args"]
                        )

                        self.assertLess(prepared, admitted)
                        self.assertNotEqual(Path(calls[prepared]["cwd"]), self.checkout)

                self.assertEqual(list(self.scratch.iterdir()), [])

    def test_dirty_checkout_performs_no_runtime_or_daemon_operations(self) -> None:
        dirty_file = self.checkout / "uncommitted-rehearsal-probe"
        dirty_file.touch()
        result = self.run_rehearsal()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(dirty_file.name, result.stderr)
        self.assertEqual(self.runtime_calls(), [])

    def prepare_contracts(self) -> Path:
        contracts = self.root / "contracts"
        for directory in ("public/openapi", "security/user_private_signing_schema"):
            (contracts / directory).mkdir(parents=True, exist_ok=True)
        (contracts / "public/openapi/openapi.v1.json").write_text("{}")
        (contracts / "security/user_private_signing_schema/schema.json").write_text("{}")
        return contracts

    def test_network_retirement_requires_confirmed_identity_and_absence(self) -> None:
        contracts = self.prepare_contracts()
        for scenario in (
            "present", "cleanup-unavailable", "post-removal-unavailable",
            "replaced", "multiple", "missing-receipt", "remove-failed", "removal-unconfirmed",
        ):
            with self.subTest(scenario=scenario):
                self.calls.unlink(missing_ok=True)
                network_state = self.root / "network.json"
                network_state.unlink(missing_ok=True)
                result = self.run_rehearsal(
                    API_CONTRACT_ROOT=str(contracts),
                    REHEARSAL_NETWORK_CASE=scenario,
                    REHEARSAL_NETWORK_STATE=str(network_state),
                )
                self.assertEqual(37, result.returncode, result.stderr)
                calls = self.recorded()
                created = next(call["args"][-1] for call in calls
                               if call["args"][:2] == ["network", "create"])
                removed = [call["args"][2:] for call in calls
                           if call["args"][:2] == ["network", "rm"]]
                if scenario == "present":
                    self.assertEqual([["created-network-id"]], removed)
                    self.assertFalse(network_state.exists())
                    self.assertEqual([], list(self.scratch.iterdir()))
                    self.assertNotIn("cleanup failed", result.stderr)
                else:
                    retained = list(self.scratch.iterdir())
                    self.assertEqual(1, len(retained), result.stderr)
                    self.assertIn(str(retained[0]), result.stderr)
                    self.assertIn(created, result.stderr)
                    self.assertIn("Runtime rehearsal cleanup failed", result.stderr)
                    if scenario == "remove-failed":
                        self.assertIn("Fixture network removal denied", result.stderr)
                    if scenario in ("cleanup-unavailable", "replaced", "multiple", "missing-receipt"):
                        self.assertEqual([], removed)
                    shutil.rmtree(retained[0])

    def test_network_cleanup_preserves_interruption_and_uncertain_state(self) -> None:
        contracts = self.prepare_contracts()
        for interruption in (signal.SIGINT, signal.SIGTERM):
            for scenario in ("present", "cleanup-unavailable"):
                with self.subTest(signal=interruption, scenario=scenario):
                    network_state = self.root / "interrupted-network.json"
                    network_state.unlink(missing_ok=True)
                    result = self.run_rehearsal(
                        API_CONTRACT_ROOT=str(contracts),
                        REHEARSAL_NETWORK_CASE=scenario,
                        REHEARSAL_NETWORK_STATE=str(network_state),
                        REHEARSAL_CREATE_SIGNAL=str(int(interruption)),
                    )
                    self.assertEqual(128 + interruption, result.returncode, result.stderr)
                    retained = list(self.scratch.iterdir())
                    if scenario == "present":
                        self.assertFalse(network_state.exists())
                        self.assertEqual([], retained)
                    else:
                        self.assertTrue(network_state.exists())
                        self.assertEqual(1, len(retained), result.stderr)
                        self.assertIn(str(retained[0]), result.stderr)
                        shutil.rmtree(retained[0])

    def test_network_admission_query_failure_cannot_mean_absence(self) -> None:
        result = self.run_rehearsal(
            API_CONTRACT_ROOT=str(self.prepare_contracts()),
            REHEARSAL_NETWORK_CASE="admission-unavailable",
        )
        self.assertNotEqual(0, result.returncode)
        self.assertIn("Fixture network inventory unavailable", result.stderr)
        self.assertFalse(any(call["args"][:2] == ["network", "create"]
                             or any(arg.endswith("/up") for arg in call["args"])
                             for call in self.runtime_calls()))
        self.assertIn("Runtime rehearsal cleanup failed", result.stderr)

    def test_host_tool_failure_only_runs_the_preflight(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_HOST_TOOLS="23")
        self.assertEqual(result.returncode, 23)
        self.assertEqual(self.runtime_calls(), [])
        self.assertEqual(list(self.scratch.iterdir()), [])

    def test_symlinked_scratch_refuses_without_touching_its_target(self) -> None:
        (self.checkout / ".git/info/exclude").write_text("tmp\n")
        self.scratch.rmdir()
        self.scratch.symlink_to(self.external_scratch, target_is_directory=True)
        canary = self.external_scratch / "keep"

        canary.write_text("unchanged")
        result = self.run_rehearsal()

        self.assertEqual(result.returncode, 2)
        self.assertIn("must not be symlinked", result.stderr)
        self.assertEqual(canary.read_text(), "unchanged")
        self.assertEqual(self.runtime_calls(), [])

    def test_partial_clone_failure_only_cleans_its_files(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_CLONE="1")
        self.assertEqual(result.returncode, 128)
        self.assertEqual(self.runtime_calls(), [])
        self.assertEqual(list(self.scratch.iterdir()), [])

    def test_post_clone_failure_cleans_its_checkout_without_mutating_operator_source(self) -> None:
        result = self.run_rehearsal()
        self.assertNotEqual(result.returncode, 0)
        status = subprocess.run([self.real_git, "status", "--porcelain"],
                                cwd=self.checkout, env=self.environment,
                                check=True, text=True, capture_output=True)
        self.assertEqual(status.stdout, "")
        self.assertEqual(list(self.scratch.iterdir()), [])
        for call in self.recorded():
            if call['tool'] == 'make' and any(value.startswith('API_CONTRACT_ROOT=') for value in call['args']):
                selected = next(value.removeprefix('HOST_TOOLS=') for value in call['args']
                                if value.startswith('HOST_TOOLS='))
                self.assertEqual(shlex.split(selected), ['python3', '-I', '-B',
                    str(self.checkout / 'docker/operations/host-tools.py')])

    def test_partial_clone_cleanup_failure_retains_path_and_original_status(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_CLONE="1", REHEARSAL_FAIL_REMOVE="1")
        self.assertEqual(result.returncode, 128)
        retained = list(self.scratch.iterdir())
        self.assertEqual(len(retained), 1)
        self.assertIn(str(retained[0]), result.stderr)
        self.assertEqual(self.runtime_calls(), [])

    def test_cleanup_failure_retains_the_private_workspace_and_reports_it(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_DOWN="1")
        self.assertNotEqual(result.returncode, 0)
        for target in ("integration/dev-local/down", "integration/dev/down", "integration/web/down", "dev/solo/down"):
            self.assertIn(f"Fixture teardown denied: {target}", result.stderr)
        teardown_requests = [call for call in self.recorded() if call["tool"] == "make" and any(
            argument.endswith("/down") for argument in call["args"])]
        self.assertTrue(teardown_requests, "The injected teardown failure must be reached")
        for call in self.runtime_calls():
            self.assertNotEqual(Path(call["cwd"]), self.checkout)
            self.assertTrue(Path(call["cwd"]).is_relative_to(self.scratch))
        retained = list(self.scratch.iterdir())
        self.assertEqual(len(retained), 1)
        self.assertIn(str(retained[0]), result.stderr)
        self.assertTrue((retained[0] / "gui" / ".git").is_dir())


if __name__ == "__main__":
    unittest.main()
