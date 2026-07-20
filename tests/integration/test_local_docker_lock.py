from __future__ import annotations

import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
LOCKER = REPO_ROOT / "docker" / "operations" / "with-local-docker-lock.py"
FAKE_DOCKER = REPO_ROOT / "tests" / "integration" / "fake-docker-context.sh"


class LocalDockerLockTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.socket = socket.socket(socket.AF_UNIX)
        self.socket_path = self.root / "docker.sock"
        self.socket.bind(str(self.socket_path))
        self.socket_alias = self.root / "docker-alias.sock"
        self.socket_alias.symlink_to(self.socket_path)
        self.bin_dir = self.root / "bin"
        self.bin_dir.mkdir()
        docker = self.bin_dir / "docker"
        docker.symlink_to(FAKE_DOCKER)
        self.environment = {
            **os.environ,
            "PATH": f"{self.bin_dir}:{os.environ['PATH']}",
            "FAKE_DOCKER_ENDPOINT": f"unix://{self.socket_path}",
        }
        for name in (
            "DOCKER_HOST",
            "DOCKER_TLS",
            "DOCKER_TLS_VERIFY",
            "DOCKER_CERT_PATH",
        ):
            self.environment.pop(name, None)

    def tearDown(self) -> None:
        self.socket.close()
        self.temporary.cleanup()

    def run_locker(
        self,
        *arguments: str,
        environment: dict[str, str] | None = None,
        cwd: Path | None = None,
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(LOCKER), *arguments],
            env=self.environment if environment is None else environment,
            cwd=cwd,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

    def test_executes_while_holding_the_kernel_lock(self) -> None:
        for family in (
            "api-contract-update",
            "dev-local-runtime",
            "dev-runtime",
            "dev-solo-runtime",
            "npm-deps",
            "npm-deps-worktree",
            "web-image",
            "web-runtime",
        ):
            with self.subTest(family=family):
                result = self.run_locker(
                    family,
                    "--",
                    sys.executable,
                    "-c",
                    "import os; print('entered', os.environ['DOCKER_CONTEXT'])",
                )

                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout, "entered default\n")

    def test_preserves_command_exit_and_signal_status(self) -> None:
        failed = self.run_locker(
            "api-contract-update",
            "--",
            sys.executable,
            "-c",
            "raise SystemExit(7)",
        )
        signalled = self.run_locker(
            "web-image",
            "--",
            sys.executable,
            "-c",
            "import os, signal; os.kill(os.getpid(), signal.SIGTERM)",
        )

        self.assertEqual(failed.returncode, 7)
        self.assertEqual(signalled.returncode, -signal.SIGTERM)

    def test_lock_families_coordinate_across_working_directories(self) -> None:
        ready = self.root / "ready"
        release = self.root / "release"
        checkout_a = self.root / "checkout-a"
        checkout_b = self.root / "checkout-b"
        checkout_a.mkdir()
        checkout_b.mkdir()
        holder = subprocess.Popen(
            [
                sys.executable,
                str(LOCKER),
                "web-image",
                "--",
                sys.executable,
                "-c",
                (
                    "from pathlib import Path; import sys, time; "
                    "ready=Path(sys.argv[1]); release=Path(sys.argv[2]); "
                    "ready.touch(); "
                    "\nwhile not release.exists(): time.sleep(0.01)"
                ),
                str(ready),
                str(release),
            ],
            env=self.environment,
            cwd=checkout_a,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            deadline = time.monotonic() + 3
            while not ready.exists() and holder.poll() is None and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertTrue(ready.exists())
            contender = self.run_locker(
                "web-image",
                "--timeout",
                "0.1",
                "--",
                sys.executable,
                "-c",
                "raise SystemExit(0)",
                environment={
                    **self.environment,
                    "FAKE_DOCKER_ENDPOINT": f"unix://{self.socket_alias}",
                },
                cwd=checkout_b,
            )
            self.assertEqual(contender.returncode, 2)
            self.assertIn("Timed out waiting", contender.stderr)
            self.assertIn("interrupt or stop that owner", contender.stderr)
            independent = self.run_locker(
                "npm-deps",
                "--",
                sys.executable,
                "-c",
                "print('independent')",
                cwd=checkout_b,
            )
            self.assertEqual(independent.returncode, 0, independent.stderr)
            self.assertEqual(independent.stdout, "independent\n")
            other_socket = socket.socket(socket.AF_UNIX)
            other_socket_path = self.root / "other-docker.sock"
            other_socket.bind(str(other_socket_path))
            try:
                other_endpoint = self.run_locker(
                    "web-image",
                    "--timeout",
                    "0.1",
                    "--",
                    "true",
                    environment={
                        **self.environment,
                        "FAKE_DOCKER_ENDPOINT": (
                            f"unix://{other_socket_path}"
                        ),
                    },
                    cwd=checkout_b,
                )
                self.assertEqual(other_endpoint.returncode, 0, other_endpoint.stderr)
            finally:
                other_socket.close()
        finally:
            release.touch()
            holder.wait(timeout=3)
        self.assertEqual(holder.returncode, 0)
        reacquired = self.run_locker(
            "web-image", "--timeout", "0.1", "--", "true", cwd=checkout_b
        )
        self.assertEqual(reacquired.returncode, 0, reacquired.stderr)

    def test_waiting_can_be_cancelled_without_a_traceback(self) -> None:
        ready = self.root / "cancel-ready"
        release = self.root / "cancel-release"
        holder = subprocess.Popen(
            [
                sys.executable,
                str(LOCKER),
                "dev-runtime",
                "--",
                sys.executable,
                "-c",
                (
                    "from pathlib import Path; import sys, time; "
                    "ready=Path(sys.argv[1]); release=Path(sys.argv[2]); "
                    "ready.touch(); "
                    "\nwhile not release.exists(): time.sleep(0.01)"
                ),
                str(ready),
                str(release),
            ],
            env=self.environment,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        waiter: subprocess.Popen[str] | None = None
        try:
            deadline = time.monotonic() + 3
            while not ready.exists() and holder.poll() is None and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertTrue(ready.exists())
            inspected = self.root / "waiter-inspected"
            waiter = subprocess.Popen(
                [sys.executable, str(LOCKER), "dev-runtime", "--", "true"],
                env={**self.environment, "FAKE_DOCKER_INSPECTED": str(inspected)},
                text=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            deadline = time.monotonic() + 3
            while not inspected.exists() and waiter.poll() is None and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertTrue(inspected.exists())
            waiter.send_signal(signal.SIGINT)
            _, stderr = waiter.communicate(timeout=3)
            self.assertEqual(waiter.returncode, 130)
            self.assertIn("was cancelled", stderr)
            self.assertNotIn("Traceback", stderr)
        finally:
            if waiter is not None and waiter.poll() is None:
                waiter.kill()
                waiter.wait(timeout=3)
            release.touch()
            holder.wait(timeout=3)

    def test_rejects_endpoint_redirects_and_non_local_contexts(self) -> None:
        for name in (
            "DOCKER_HOST",
            "DOCKER_TLS",
            "DOCKER_TLS_VERIFY",
            "DOCKER_CERT_PATH",
        ):
            with self.subTest(name=name):
                redirected = dict(self.environment, **{name: "1"})
                result = self.run_locker(
                    "npm-deps", "--", "true", environment=redirected
                )
                self.assertEqual(result.returncode, 2)
                self.assertIn(name, result.stderr)

        remote = dict(self.environment, FAKE_DOCKER_ENDPOINT="tcp://docker.example:2376")
        result = self.run_locker(
            "npm-deps", "--", "true", environment=remote
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("local Unix socket", result.stderr)

    def test_rejects_unknown_family_bad_timeout_and_missing_command(self) -> None:
        cases = [
            ("unknown", "--", "true"),
            ("npm-deps", "--timeout", "0", "--", "true"),
            ("npm-deps", "--timeout", "3601", "--", "true"),
            ("npm-deps", "--"),
        ]
        for arguments in cases:
            with self.subTest(arguments=arguments):
                result = self.run_locker(*arguments)
                self.assertEqual(result.returncode, 2)


if __name__ == "__main__":
    unittest.main()
