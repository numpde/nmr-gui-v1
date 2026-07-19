from __future__ import annotations

import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
SUPERVISOR = REPO_ROOT / "docker" / "operations" / "supervise-compose-service.py"
FIXTURE = REPO_ROOT / "tests" / "integration" / "fake-compose-supervision.sh"
CONTAINER_ID = "a" * 64
ENDPOINT_ID = "b" * 64


class ComposeServiceSupervisionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.bin_dir = self.root / "bin"
        self.bin_dir.mkdir()
        for name in ("docker", "make"):
            (self.bin_dir / name).symlink_to(FIXTURE)
        self.compose = self.bin_dir / "fake-compose"
        self.compose.symlink_to(FIXTURE)
        self.stop_request_dir = self.root / "stop-requests"
        self.stop_request_dir.mkdir()
        self.stop_request = self.stop_request_dir / "request-test"
        self.down_record = self.root / "down-record"
        self.stop_record = self.root / "stop-record"
        self.environment = {
            **os.environ,
            "PATH": f"{self.bin_dir}:{os.environ['PATH']}",
            "FAKE_CONTAINER_ID": CONTAINER_ID,
            "FAKE_DOWN_RECORD": str(self.down_record),
            "FAKE_STOP_RECORD": str(self.stop_record),
            "NMR_GUI_DOCKER_ENDPOINT_ID": ENDPOINT_ID,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def run_supervisor(self, **environment: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                str(SUPERVISOR),
                "--service",
                "web",
                "--stop-request-dir",
                str(self.stop_request_dir),
                "--down-target",
                "_web/down-final",
                "--",
                str(self.compose),
            ],
            env={**self.environment, **environment},
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

    def assert_down_once(self) -> None:
        self.assertEqual(self.down_record.read_text(encoding="utf-8"), "_web/down-final\n")

    def run_start_admission(self, endpoint_id: str = ENDPOINT_ID) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                str(SUPERVISOR),
                "--require-no-live-stop",
                str(self.stop_request_dir),
            ],
            env={**self.environment, "NMR_GUI_DOCKER_ENDPOINT_ID": endpoint_id},
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

    def write_stop_request(self, requested_container: str = "pending") -> None:
        identity = subprocess.run(
            [sys.executable, str(SUPERVISOR), "--process-identity", str(os.getpid())],
            text=True,
            stdout=subprocess.PIPE,
            check=True,
        ).stdout.split()
        self.stop_request.write_text(
            f"{identity[0]} {identity[1]} {identity[2]} {ENDPOINT_ID} {requested_container}\n",
            encoding="ascii",
        )

    def test_returns_the_stopped_container_exit_status_and_finalizes(self) -> None:
        result = self.run_supervisor(FAKE_CONTAINER_STATE="false 7")
        self.assertEqual(result.returncode, 7, result.stderr)
        self.assertIn("service output", result.stdout)
        self.assert_down_once()

    def test_rejects_log_completion_while_the_container_is_running(self) -> None:
        result = self.run_supervisor(FAKE_CONTAINER_STATE="true 0")
        self.assertEqual(result.returncode, 2)
        self.assertIn("still running", result.stderr)
        self.assert_down_once()

    def test_an_intentional_stop_is_successful_and_cleanup_failure_is_not_hidden(self) -> None:
        self.write_stop_request()
        stopped = self.run_supervisor(FAKE_CONTAINER_STATE="false 143")
        self.assertEqual(stopped.returncode, 0, stopped.stderr)
        self.assertEqual(
            self.stop_record.read_text(encoding="utf-8"), f"{CONTAINER_ID}\n"
        )
        self.down_record.unlink()
        self.stop_record.unlink()
        cleanup_failed = self.run_supervisor(
            FAKE_CONTAINER_STATE="false 143", FAKE_DOWN_STATUS="6"
        )
        self.assertEqual(cleanup_failed.returncode, 6)

    def test_cleanup_failure_does_not_replace_a_service_failure(self) -> None:
        result = self.run_supervisor(
            FAKE_CONTAINER_STATE="false 9", FAKE_DOWN_STATUS="6"
        )
        self.assertEqual(result.returncode, 9)
        self.assert_down_once()

    def test_live_stop_blocks_only_its_admitted_docker_endpoint(self) -> None:
        self.write_stop_request()
        blocked = self.run_start_admission()
        other_endpoint = self.run_start_admission("c" * 64)
        self.assertEqual(blocked.returncode, 2)
        self.assertIn("prevents starting", blocked.stderr)
        self.assertEqual(other_endpoint.returncode, 0, other_endpoint.stderr)

    def test_multiple_live_requesters_share_one_exact_stop(self) -> None:
        self.write_stop_request()
        requester = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(10)"])
        try:
            identity = subprocess.run(
                [sys.executable, str(SUPERVISOR), "--process-identity", str(requester.pid)],
                text=True,
                stdout=subprocess.PIPE,
                check=True,
            ).stdout.split()
            second = self.stop_request_dir / "request-second"
            second.write_text(
                f"{identity[0]} {identity[1]} {identity[2]} {ENDPOINT_ID} pending\n",
                encoding="ascii",
            )
            result = self.run_supervisor(FAKE_CONTAINER_STATE="false 143")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(
                self.stop_record.read_text(encoding="utf-8"), f"{CONTAINER_ID}\n"
            )
        finally:
            requester.terminate()
            requester.wait(timeout=3)

    def test_rejects_a_live_request_for_another_container_generation(self) -> None:
        self.write_stop_request("c" * 64)
        result = self.run_supervisor(FAKE_CONTAINER_STATE="true 0")
        self.assertEqual(result.returncode, 2)
        self.assertIn("does not name", result.stderr)
        self.assertFalse(self.stop_record.exists())
        self.assert_down_once()

    def test_discards_a_request_whose_requester_has_ended(self) -> None:
        boot_id = Path("/proc/sys/kernel/random/boot_id").read_text(encoding="ascii").strip()
        self.stop_request.write_text(
            f"999999999 1 {boot_id} {ENDPOINT_ID} pending\n", encoding="ascii"
        )
        result = self.run_supervisor(FAKE_CONTAINER_STATE="false 8")
        self.assertEqual(result.returncode, 8)
        self.assertFalse(self.stop_request.exists())
        self.assert_down_once()

    def test_rejects_ambiguous_container_selection_and_still_finalizes(self) -> None:
        result = self.run_supervisor(FAKE_CONTAINER_ID="")
        self.assertEqual(result.returncode, 2)
        self.assertIn("exactly one", result.stderr)
        self.assert_down_once()

    def assert_signal_finalizes(self, sent_signal: signal.Signals, status: int) -> None:
        ready = self.root / "logs-ready"
        release = self.root / "logs-release"
        process = subprocess.Popen(
            [
                sys.executable,
                str(SUPERVISOR),
                "--service",
                "web",
                "--stop-request-dir",
                str(self.stop_request_dir),
                "--down-target",
                "_web/down-final",
                "--",
                str(self.compose),
            ],
            env={
                **self.environment,
                "FAKE_LOGS_READY": str(ready),
                "FAKE_LOGS_RELEASE": str(release),
            },
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        try:
            deadline = time.monotonic() + 3
            while not ready.exists() and process.poll() is None and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertTrue(ready.exists())
            process.send_signal(sent_signal)
            process.communicate(timeout=3)
            self.assertEqual(process.returncode, status)
            self.assert_down_once()
        finally:
            release.touch()
            if process.poll() is None:
                process.kill()
                process.wait(timeout=3)

    def test_interrupt_maps_to_130_and_finalizes(self) -> None:
        self.assert_signal_finalizes(signal.SIGINT, 130)

    def test_termination_maps_to_143_and_finalizes(self) -> None:
        self.assert_signal_finalizes(signal.SIGTERM, 143)

    def test_malformed_arguments_fail_without_inventing_cleanup_authority(self) -> None:
        result = subprocess.run(
            [sys.executable, str(SUPERVISOR), "--service", "web"],
            env=self.environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("requires", result.stderr)
        self.assertFalse(self.down_record.exists())

    def test_process_identity_is_published_by_the_lease_owner(self) -> None:
        result = subprocess.run(
            [sys.executable, str(SUPERVISOR), "--process-identity", str(os.getpid())],
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        pid, started, boot_id = result.stdout.split()
        self.assertEqual(pid, str(os.getpid()))
        self.assertTrue(started.isdigit())
        self.assertRegex(boot_id, r"^[0-9a-f-]{36}$")


if __name__ == "__main__":
    unittest.main()
