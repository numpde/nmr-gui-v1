from __future__ import annotations

from contextlib import contextmanager
import fcntl
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from typing import Iterator, TextIO


REPO_ROOT = Path(__file__).resolve().parents[2]
SUPERVISOR = REPO_ROOT / "docker" / "operations" / "supervise-compose-service.py"
FIXTURE = REPO_ROOT / "tests" / "integration" / "fake-compose-supervision.sh"
CONTAINER_ID = "a" * 64
ENDPOINT_ID = "b" * 64


class ComposeServiceSupervisionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)

        hooks = self.root / 'test-hooks'

        hooks.mkdir()
        (hooks / 'sitecustomize.py').symlink_to(REPO_ROOT / 'tests/integration/filesystem_faults.py')
        self.bin_dir = self.root / "bin"

        self.bin_dir.mkdir()

        for name in ("docker", "make"):
            (self.bin_dir / name).symlink_to(FIXTURE)

        self.compose = self.bin_dir / "fake-compose"

        self.compose.symlink_to(FIXTURE)
        self.stop_request_dir = self.root / "tmp/runtime-stops/web"

        for state_directory in (self.root / 'tmp', self.root / 'tmp/runtime-stops', self.stop_request_dir):
            state_directory.mkdir(mode=0o700)

        self.incomplete_teardown = self.stop_request_dir / f"incomplete-{ENDPOINT_ID}"
        self.down_record = self.root / "down-record"
        self.stop_record = self.root / "stop-record"

        self.environment = {
            **os.environ,
            "PATH": f"{self.bin_dir}:{os.environ['PATH']}",
            "FAKE_CONTAINER_ID": CONTAINER_ID,
            "FAKE_DOWN_RECORD": str(self.down_record),
            "FAKE_STOP_RECORD": str(self.stop_record),
            "NMR_GUI_DOCKER_ENDPOINT_ID": ENDPOINT_ID,
            "NMR_GUI_LOCAL_STATE_ROOT": str(self.root / "tmp"),
            'PYTHONPATH': str(hooks),
            'FIXTURE_ROOT': str(self.root),
            'PYTHONDONTWRITEBYTECODE': '1',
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
            timeout=5,
        )

    def run_stop_request(self, command: list[str]) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                str(SUPERVISOR),
                "--request-stop",
                str(self.stop_request_dir),
                "--",
                *command,
            ],
            env=self.environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

    def run_teardown_completion(self, command: list[str]) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                sys.executable,
                str(SUPERVISOR),
                "--complete-teardown",
                str(self.stop_request_dir),
                "--",
                *command,
            ],
            env=self.environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

    @contextmanager
    def live_stop_request(
        self,
        *,
        path: Path | None = None,
        endpoint_id: str = ENDPOINT_ID,
        content: str | None = None,
    ) -> Iterator[TextIO]:
        request_path = path or (self.stop_request_dir / "request-test")

        with request_path.open("w+", encoding="ascii") as request:
            os.fchmod(request.fileno(), 0o600)
            fcntl.flock(request, fcntl.LOCK_EX)
            request.write(content if content is not None else f"{endpoint_id}\n")
            request.flush()
            yield request

    def wait_for_path(self, path: Path) -> None:
        deadline = time.monotonic() + 3

        while not path.exists() and (time.monotonic() < deadline):
            time.sleep(0.01)

        self.assertTrue(path.exists(), f"Timed out waiting for {path}")

    def assert_down_once(self) -> None:
        self.assertEqual(self.down_record.read_text(encoding="utf-8"), "_web/down-final\n")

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

    def test_rejects_log_failure_while_the_container_is_running(self) -> None:
        result = self.run_supervisor(FAKE_CONTAINER_STATE="true 0", FAKE_LOGS_STATUS="23")

        self.assertEqual(result.returncode, 2)

        self.assertIn(
            "Docker log following failed while the service was still running.",
            result.stderr,
        )

        self.assert_down_once()

    def test_intentional_stop_succeeds_and_cleanup_failure_remains_durable(self) -> None:
        with self.live_stop_request():
            stopped = self.run_supervisor(FAKE_CONTAINER_STATE="false 143")

        self.assertEqual(stopped.returncode, 0, stopped.stderr)
        self.assertEqual(self.stop_record.read_text(encoding="utf-8"), f"{CONTAINER_ID}\n")
        self.assertFalse(self.incomplete_teardown.exists())

        self.down_record.unlink()
        self.stop_record.unlink()

        with self.live_stop_request(path=self.stop_request_dir / "request-second"):
            failed = self.run_supervisor(FAKE_CONTAINER_STATE="false 143", FAKE_DOWN_STATUS="6")

        self.assertEqual(failed.returncode, 6)
        self.assertTrue(self.incomplete_teardown.exists())
        self.assertEqual(self.run_start_admission().returncode, 2)

    def test_cleanup_failure_does_not_replace_a_service_failure(self) -> None:
        result = self.run_supervisor(FAKE_CONTAINER_STATE="false 9", FAKE_DOWN_STATUS="6")

        self.assertEqual(result.returncode, 9)
        self.assert_down_once()
        self.assertTrue(self.incomplete_teardown.exists())
        self.assertEqual(self.run_start_admission().returncode, 2)

    def test_live_stop_blocks_only_its_admitted_docker_endpoint(self) -> None:
        with self.live_stop_request():
            blocked = self.run_start_admission()
            other_endpoint = self.run_start_admission("c" * 64)

        self.assertEqual(blocked.returncode, 2)
        self.assertIn("prevents starting", blocked.stderr)
        self.assertEqual(other_endpoint.returncode, 0, other_endpoint.stderr)

    def test_multiple_live_requests_share_one_attached_stop(self) -> None:
        second = self.stop_request_dir / "request-second"

        with self.live_stop_request(), self.live_stop_request(path=second):
            result = self.run_supervisor(FAKE_CONTAINER_STATE="false 143")

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(self.stop_record.read_text(encoding="utf-8"), f"{CONTAINER_ID}\n")
            self.assertFalse(self.incomplete_teardown.exists())
            self.assertEqual(self.run_start_admission().returncode, 2)

        self.assertEqual(self.run_start_admission().returncode, 0)
        self.assertEqual(list(self.stop_request_dir.iterdir()), [])

    def test_reaps_an_unlocked_request_without_trusting_its_payload(self) -> None:
        stale = self.stop_request_dir / "request-stale"

        stale.write_text("not a request\n", encoding="ascii")
        stale.chmod(0o600)
        result = self.run_start_admission()

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(stale.exists())

    def test_record_admission_preserves_nonprivate_files_redirects_and_fifos(self) -> None:
        outside = self.root / 'record-target'

        outside.write_text('preserve')

        for name in ('.request-invalid', 'request-invalid', f'incomplete-{ENDPOINT_ID}'):
            for kind in ('nonprivate', 'symlink', 'fifo'):
                with self.subTest(record=name, kind=kind):
                    record = self.stop_request_dir / name

                    if kind == 'fifo':
                        os.mkfifo(record, 0o600)
                    elif kind == 'symlink':
                        record.symlink_to(outside)
                    else:
                        record.write_text('preserve')
                        record.chmod(0o666)

                    identity = record.lstat().st_ino

                    try:
                        result = self.run_start_admission()

                        self.assertEqual(2, result.returncode, result.stderr)
                        self.assertEqual(identity, record.lstat().st_ino)
                        self.assertRegex(result.stderr, r'(?i)(rerun|retry).*command')
                        self.assertEqual('preserve', outside.read_text())

                        if kind == 'nonprivate':
                            self.assertIn('private operator-owned regular file', result.stderr)
                            self.assertEqual('preserve', record.read_text())
                    finally:
                        record.unlink()

    def test_rejects_malformed_live_stop_state(self) -> None:
        for content in ('not a request\n', ENDPOINT_ID + '\n' * 4096):
            with self.subTest(content_length=len(content)), self.live_stop_request(content=content):
                malformed_request = self.run_start_admission()

                self.assertEqual(2, malformed_request.returncode)
                self.assertRegex(malformed_request.stderr, r'(?i)(rerun|retry).*command')

        self.incomplete_teardown.write_text("unexpected\n", encoding="ascii")
        self.incomplete_teardown.chmod(0o600)
        malformed_marker = self.run_start_admission()

        self.assertEqual(malformed_marker.returncode, 2)
        self.assertIn("marker is malformed", malformed_marker.stderr)
        self.assertIn(str(self.incomplete_teardown), malformed_marker.stderr)
        self.assertRegex(malformed_marker.stderr, r'(?i)(rerun|retry).*command')
        mutation = self.root / "teardown-ran"

        completion = self.run_teardown_completion(
            [
                sys.executable,
                "-c",
                f"from pathlib import Path; Path({str(mutation)!r}).touch()",
            ]
        )

        self.assertEqual(completion.returncode, 2)
        self.assertFalse(mutation.exists())

    def test_rejects_ambiguous_container_selection_and_still_finalizes(self) -> None:
        result = self.run_supervisor(FAKE_CONTAINER_ID="")

        self.assertEqual(result.returncode, 2)
        self.assertIn("exactly one", result.stderr)
        self.assert_down_once()

    def test_successful_direct_teardown_clears_incomplete_state(self) -> None:
        result = self.run_stop_request([sys.executable, str(SUPERVISOR), "--accept-published", "--", "true"])

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn("remains incomplete", result.stderr)
        self.assertEqual(list(self.stop_request_dir.iterdir()), [])

    def test_stop_record_cleanup_preserves_primary_status_and_ordinary_retry(self) -> None:
        fault = self.root / 'fault-unlink-prefix'

        for (command, expected_status) in (
            (['false'], 1),
            (['true'], 2),
            (
                [sys.executable, '-c', 'import os, signal; os.kill(os.getpid(), signal.SIGTERM)'],
                143,
            ),
        ):
            with self.subTest(command=command):
                fault.write_text('request-')
                result = self.run_stop_request(command)

                self.assertEqual(expected_status, result.returncode, result.stderr)
                self.assertIn('Compose stop cleanup failed at', result.stderr)
                self.assertTrue(list(self.stop_request_dir.glob('request-*')))
                fault.unlink()
                self.assertEqual(0, self.run_start_admission().returncode)
                self.assertEqual([], list(self.stop_request_dir.iterdir()))

    def test_killed_stop_publication_recovers_without_housekeeping(self) -> None:
        for phase in ('created', 'linked'):
            with self.subTest(phase=phase):
                phase_file = self.root / 'pause-stop-phase'
                ready = self.root / 'stop-publication-paused'

                phase_file.write_text(phase)

                publisher = subprocess.Popen(
                    [
                        sys.executable,
                        str(SUPERVISOR),
                        '--request-stop',
                        str(self.stop_request_dir),
                        '--',
                        'true',
                    ],
                    env=self.environment,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                )

                admission = None

                try:
                    self.wait_for_path(ready)
                    self.assertTrue(list(self.stop_request_dir.glob('.request-*')))

                    if phase == 'linked':
                        blocked = self.run_start_admission()

                        self.assertEqual(2, blocked.returncode, blocked.stderr)
                        self.assertTrue(list(self.stop_request_dir.glob('.request-*')))
                    else:
                        admission = subprocess.Popen(
                            [
                                sys.executable,
                                str(SUPERVISOR),
                                '--require-no-live-stop',
                                str(self.stop_request_dir),
                            ],
                            env=self.environment,
                            stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE,
                            text=True,
                        )

                        time.sleep(0.05)
                        self.assertIsNone(admission.poll())

                    publisher.kill()
                    publisher.communicate(timeout=5)

                    if admission is not None:
                        (_, error) = admission.communicate(timeout=5)

                        self.assertEqual(0, admission.returncode, error)

                    recovered = self.run_start_admission()

                    self.assertEqual(0, recovered.returncode, recovered.stderr)
                    self.assertEqual([], list(self.stop_request_dir.iterdir()))
                finally:
                    if (admission is not None) and (admission.poll() is None):
                        admission.kill()
                        admission.communicate(timeout=5)

                    if publisher.poll() is None:
                        publisher.kill()
                        publisher.communicate(timeout=5)

                    phase_file.unlink(missing_ok=True)
                    ready.unlink(missing_ok=True)

    def test_failed_teardown_completion_creates_a_start_barrier(self) -> None:
        failed = self.run_teardown_completion(["false"])

        self.assertEqual(failed.returncode, 1)
        self.assertTrue(self.incomplete_teardown.exists())
        self.assertEqual(self.run_start_admission().returncode, 2)
        completed = self.run_teardown_completion(["true"])

        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertFalse(self.incomplete_teardown.exists())

    def test_teardown_child_retains_the_inherited_runtime_lock(self) -> None:
        lock_path = self.root / "runtime-lock"
        ready = self.root / "teardown-ready"
        release = self.root / "teardown-release"
        lock_descriptor = os.open(lock_path, os.O_RDWR | os.O_CREAT, 0o600)

        fcntl.flock(lock_descriptor, fcntl.LOCK_EX)
        os.set_inheritable(lock_descriptor, True)

        command = (
            f"from pathlib import Path; import time; "
            f"ready=Path({str(ready)!r}); release=Path({str(release)!r}); "
            f"ready.touch(); "
            f"\n"
            f"while not release.exists(): time.sleep(0.01)"
        )

        owner = subprocess.Popen(
            [
                sys.executable,
                str(SUPERVISOR),
                "--complete-teardown",
                str(self.stop_request_dir),
                "--",
                sys.executable,
                "-c",
                command,
            ],
            env=self.environment,
            pass_fds=(lock_descriptor,),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        os.close(lock_descriptor)
        contender = os.open(lock_path, os.O_RDWR)

        try:
            self.wait_for_path(ready)
            owner.kill()
            owner.wait(timeout=3)

            with self.assertRaises(BlockingIOError):
                fcntl.flock(contender, fcntl.LOCK_EX | fcntl.LOCK_NB)

            release.touch()
            deadline = time.monotonic() + 3

            while time.monotonic() < deadline:
                try:
                    fcntl.flock(contender, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    time.sleep(0.01)
            else:
                self.fail("Teardown child did not release the inherited runtime lock")
        finally:
            release.touch()
            os.close(contender)

            if owner.poll() is None:
                owner.kill()
                owner.wait(timeout=3)

    def test_direct_stop_reports_a_signalled_child_as_a_shell_status(self) -> None:
        result = self.run_stop_request(
            [sys.executable, "-c", "import os, signal; os.kill(os.getpid(), signal.SIGTERM)"]
        )

        self.assertEqual(result.returncode, 143)

    def test_failed_direct_teardown_stays_blocking_until_completion_succeeds(self) -> None:
        failed = self.run_stop_request([sys.executable, str(SUPERVISOR), "--accept-published", "--", "false"])

        self.assertEqual(failed.returncode, 1)
        self.assertIn("exact teardown remains incomplete", failed.stderr)
        self.assertTrue(self.incomplete_teardown.exists())
        self.assertEqual(self.run_start_admission().returncode, 2)

        failed_completion = self.run_teardown_completion(["false"])

        self.assertEqual(failed_completion.returncode, 1)
        self.assertTrue(self.incomplete_teardown.exists())
        completed = self.run_teardown_completion(["true"])

        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertFalse(self.incomplete_teardown.exists())
        self.assertEqual(self.run_start_admission().returncode, 0)

    def test_dead_publisher_cannot_be_accepted_by_its_surviving_child(self) -> None:
        ready = self.root / "child-ready"
        release = self.root / "child-release"
        status = self.root / "child-status"
        mutation = self.root / "teardown-ran"
        teardown = f"from pathlib import Path; Path({str(mutation)!r}).touch()"

        child = (
            f"from pathlib import Path; import subprocess, sys, time; "
            f"ready=Path({str(ready)!r}); release=Path({str(release)!r}); "
            f"ready.touch(); "
            f"\n"
            f"while not release.exists(): time.sleep(0.01)\n"
            f"result=subprocess.run([sys.executable, {str(SUPERVISOR)!r}, "
            f"'--accept-published', '--', sys.executable, '-c', {teardown!r}]); "
            f"Path({str(status)!r}).write_text(str(result.returncode))"
        )

        publisher = subprocess.Popen(
            [
                sys.executable,
                str(SUPERVISOR),
                "--request-stop",
                str(self.stop_request_dir),
                "--",
                sys.executable,
                "-c",
                child,
            ],
            env=self.environment,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        try:
            self.wait_for_path(ready)
            publisher.kill()
            publisher.wait(timeout=3)
            release.touch()
            self.wait_for_path(status)
            self.assertEqual(status.read_text(encoding="utf-8"), "2")
            self.assertFalse(mutation.exists())
            self.assertFalse(self.incomplete_teardown.exists())
            self.assertEqual(self.run_start_admission().returncode, 0)
        finally:
            if publisher.poll() is None:
                publisher.kill()
                publisher.wait(timeout=3)

    def test_another_live_request_blocks_start_after_direct_teardown(self) -> None:
        with self.live_stop_request(path=self.stop_request_dir / "request-other"):
            result = self.run_stop_request(
                [
                    sys.executable,
                    str(SUPERVISOR),
                    "--accept-published",
                    "--",
                    "true",
                ]
            )

            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertFalse(self.incomplete_teardown.exists())
            self.assertEqual(self.run_start_admission().returncode, 2)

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
            self.wait_for_path(ready)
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
        missing_endpoint = self.run_supervisor(NMR_GUI_DOCKER_ENDPOINT_ID="")

        self.assertEqual(missing_endpoint.returncode, 2)
        self.assertIn("endpoint identity is unavailable", missing_endpoint.stderr)
        self.assertFalse(self.down_record.exists())

    def test_state_path_conflicts_never_write_through_to_unrelated_data(self) -> None:
        import shutil

        outside = self.root / "outside"

        outside.mkdir()
        (outside / "keep").write_text("preserve")

        for relative in ("tmp", "tmp/runtime-stops", "tmp/runtime-stops/web"):
            for kind in ("symlink", "file", "writable-parent"):
                with self.subTest(path=relative, kind=kind):
                    state = self.root / "tmp"

                    if state.is_symlink() or state.is_file():
                        state.unlink()
                    elif state.exists():
                        shutil.rmtree(state)

                    path = self.root / relative

                    for parent in reversed(path.parents):
                        if parent.is_relative_to(self.root):
                            parent.mkdir(mode=0o700, exist_ok=True)

                    if kind == "symlink":
                        path.symlink_to(outside, target_is_directory=True)
                    elif kind == "file":
                        path.write_text("preserve")
                    else:
                        path.mkdir(mode=0o666)
                        path.chmod(0o666)

                    result = self.run_stop_request(["true"])

                    self.assertEqual(2, result.returncode, result.stderr)
                    self.assertEqual(["keep"], [entry.name for entry in outside.iterdir()])
                    self.assertRegex(result.stderr, r'(?i)(rerun|retry).*command')
                    self.assertEqual("preserve", (outside / "keep").read_text())

                    if kind == "file":
                        self.assertEqual("preserve", path.read_text())


if __name__ == "__main__":
    unittest.main()
