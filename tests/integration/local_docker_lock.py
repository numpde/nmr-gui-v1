from __future__ import annotations

from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import signal
import shlex
import socket
import subprocess
import sys
import tempfile
import time
from typing import Iterator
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
            "DOCKER_CONTEXT",
            "DOCKER_HOST",
            "DOCKER_TLS",
            "DOCKER_TLS_VERIFY",
            "DOCKER_CERT_PATH",
        ):
            self.environment.pop(name, None)

        self.environment["DOCKER_CONTEXT"] = "default"

    def test_missing_context_is_rejected(self) -> None:
        environment = dict(self.environment)

        environment.pop("DOCKER_CONTEXT")
        result = self.run_locker("web-image", "--", sys.executable, "-c", "pass", environment=environment)

        self.assertNotEqual(0, result.returncode)
        self.assertIn("Select a local Docker context explicitly", result.stderr)

    def test_admitted_name_is_retained_without_exporting_public_selector(self) -> None:
        result = self.run_locker(
            "--admit-endpoint",
            "--",
            sys.executable,
            "-c",
            "import os; print(os.environ['NMR_GUI_DOCKER_CONTEXT_NAME']); print('DOCKER_CONTEXT' in os.environ)",
        )

        self.assertEqual(result.returncode, 0, result.stderr)

        self.assertEqual(result.stdout,
            "default\n"
            "False\n")

    def test_context_inspection_failure_preserves_its_cause_before_running_the_child(self) -> None:
        child_effect = self.root / "child-started"

        command = (
            "--admit-endpoint",
            "--",
            sys.executable,
            "-c",
            "from pathlib import Path; import sys; Path(sys.argv[1]).touch()",
            str(child_effect),
        )

        for cause in ("Docker context directory is not readable", ""):
            with self.subTest(cause=cause):
                result = self.run_locker(
                    *command,
                    environment={
                        **self.environment,
                        "DOCKER_CONTEXT": "review-engine",
                        "FAKE_DOCKER_INSPECT_STATUS": "23",
                        "FAKE_DOCKER_INSPECT_ERROR": cause,
                    },
                )

                self.assertEqual(2, result.returncode)
                self.assertIn("review-engine", result.stderr)
                self.assertIn(cause or "23", result.stderr)
                self.assertFalse(child_effect.exists())

        repaired = self.run_locker(
            *command,
            environment={
                **self.environment,
                "DOCKER_CONTEXT": "review-engine",
            },
        )

        self.assertEqual(0, repaired.returncode, repaired.stderr)
        self.assertTrue(child_effect.exists())

    def test_missing_docker_reports_the_selected_context_before_running_the_child(self) -> None:
        result = self.run_locker(
            "--admit-endpoint",
            "--",
            sys.executable,
            "-c",
            "print('child started')",
            environment={
                **self.environment,
                "DOCKER_CONTEXT": "review-engine",
                "PATH": str(self.root / "no-tools"),
            },
        )

        self.assertEqual(2, result.returncode)
        self.assertIn("review-engine", result.stderr)
        self.assertIn("docker", result.stderr.lower())
        self.assertEqual("", result.stdout)

    def test_recursive_make_keeps_the_pinned_endpoint(self) -> None:
        result = self.run_locker(
            "--admit-endpoint",
            "--",
            "make",
            "--no-print-directory",
            "-f",
            str(REPO_ROOT / "Makefile"),
            "--eval",
            "selector-proof: ; @$(LOCAL_DOCKER_LOCK) --admit-endpoint -- " + sys.executable + " -c 'print(123)'",
            "selector-proof",
            "DOCKER_CONTEXT=default",
            cwd=REPO_ROOT,
        )

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "123\n")

    def test_public_contract_generation_excludes_source_writers_on_other_engines(self) -> None:
        ready = self.root / "generation-ready"
        makefile = self.root / "generation.mk"
        probe = shlex.join([
            sys.executable, "-c",
            "from pathlib import Path; import sys; Path(sys.argv[1]).touch(); sys.stdin.read(1)",
            str(ready),
        ])
        makefile.write_text(
            f"include {REPO_ROOT}/Makefile\n"
            f"override LOCAL_DOCKER_LOCK := {sys.executable} {LOCKER}\n"
            "override HOST_TOOLS := true\n"
            "guard-api-contract-unmounted:\n\t@true\n"
            f"_api-contract/generate:\n\t@{probe}\n"
        )
        generator = subprocess.Popen(
            ["make", "--no-print-directory", "-f", str(makefile), "api-contract/generate",
             f"MAKE=make --no-print-directory -f {makefile}"],
            cwd=REPO_ROOT, env=self.environment, text=True,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True,
        )
        try:
            deadline = time.monotonic() + 5
            while not ready.exists() and generator.poll() is None and time.monotonic() < deadline:
                time.sleep(0.01)
            if not ready.exists():
                errors = "Timed out waiting for the output fixture"
                if generator.poll() is not None:
                    _, errors = generator.communicate(timeout=5)
                self.fail(f"Public generation did not reach its output owner: {errors}")
            with socket.socket(socket.AF_UNIX) as other_engine:
                other_endpoint = self.root / "other-engine.sock"
                other_engine.bind(str(other_endpoint))
                writer = self.run_locker(
                    "npm-deps-worktree", "--timeout", "0.2", "--", sys.executable, "-c", "pass",
                    environment={**self.environment, "FAKE_DOCKER_ENDPOINT": f"unix://{other_endpoint}"},
                )
            self.assertEqual(2, writer.returncode, writer.stderr)
            self.assertIn("npm-deps-worktree", writer.stderr)
            self.assertIn("Timed out", writer.stderr)
        finally:
            try:
                _, errors = generator.communicate(input="x" if generator.poll() is None else None, timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(generator.pid, signal.SIGKILL)
                generator.communicate(timeout=5)
                raise
        self.assertEqual(0, generator.returncode, errors)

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

    @contextmanager
    def hold_lock(self, family: str, *, cwd: Path | None = None) -> Iterator[None]:
        nonce = time.monotonic_ns()
        ready = self.root / f"{family}-{nonce}-ready"
        release = self.root / f"{family}-{nonce}-release"

        holder = subprocess.Popen(
            [
                sys.executable,
                str(LOCKER),
                family,
                "--",
                sys.executable,
                "-c",
                (
                    "from pathlib import Path; import sys, time; "
                    "ready=Path(sys.argv[1]); release=Path(sys.argv[2]); "
                    "ready.touch(); "
                    "\n"
                    "while not release.exists(): time.sleep(0.01)"
                ),
                str(ready),
                str(release),
            ],
            env=self.environment,
            cwd=cwd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        try:
            deadline = time.monotonic() + 3

            while not ready.exists() and (holder.poll() is None) and (time.monotonic() < deadline):
                time.sleep(0.01)

            self.assertTrue(ready.exists())
            yield
        finally:
            release.touch()
            holder.wait(timeout=3)
            self.assertEqual(holder.returncode, 0)

    def test_executes_while_holding_the_kernel_lock(self) -> None:
        for family in (
            "npm-deps-worktree",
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
                    ("import os; print('entered', os.environ['DOCKER_HOST']); print('DOCKER_CONTEXT' in os.environ)"),
                )

                self.assertEqual(result.returncode, 0, result.stderr)

                self.assertEqual(
                    result.stdout,
                    f"entered unix://{self.socket_path}\n"
                    f"False\n",
                )

    def test_preserves_command_exit_and_signal_status(self) -> None:
        failed = self.run_locker(
            "npm-deps-worktree",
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

    def test_admits_the_endpoint_without_waiting_for_its_runtime_lock(self) -> None:
        with self.hold_lock("dev-runtime"):
            admitted = self.run_locker(
                "--admit-endpoint",
                "--",
                sys.executable,
                "-c",
                (
                    "import os; print(os.environ['DOCKER_HOST']); "
                    "print('DOCKER_CONTEXT' in os.environ); "
                    "print(os.environ['NMR_GUI_DOCKER_ENDPOINT_ID'])"
                ),
            )

            expected_endpoint_id = hashlib.sha256(os.fsencode(str(self.socket_path.resolve(strict=True)))).hexdigest()

            self.assertEqual(admitted.returncode, 0, admitted.stderr)

            self.assertEqual(
                admitted.stdout,
                f"unix://{self.socket_path}\n"
                f"False\n"
                f"{expected_endpoint_id}\n",
            )

    def test_pins_descendants_when_the_selected_context_is_retargeted(self) -> None:
        other_socket = socket.socket(socket.AF_UNIX)
        other_socket_path = self.root / "other-docker.sock"

        other_socket.bind(str(other_socket_path))
        endpoint_file = self.root / "context-endpoint"

        endpoint_file.write_text(f"unix://{self.socket_path}\n", encoding="utf-8")

        try:
            result = self.run_locker(
                "--context",
                "edge",
                "--admit-endpoint",
                "--",
                sys.executable,
                "-c",
                (
                    "from pathlib import Path; import os, subprocess, sys; "
                    "endpoint=Path(sys.argv[1]); "
                    "read=lambda: subprocess.check_output(['docker', 'endpoint'], text=True).strip(); "
                    "print(os.environ['DOCKER_HOST']); "
                    "print('DOCKER_CONTEXT' in os.environ); "
                    "print(read()); "
                    "endpoint.write_text(sys.argv[2] + '\\n', encoding='utf-8'); "
                    "print(read()); "
                    "nested=subprocess.run([sys.executable, sys.argv[3], '--admit-endpoint', '--', 'docker', 'endpoint'], text=True, capture_output=True); "
                    "print(nested.returncode); print(nested.stdout.strip()); "
                    "print(nested.stderr, end='', file=sys.stderr)"
                ),
                str(endpoint_file),
                f"unix://{other_socket_path}",
                str(LOCKER),
                environment={
                    **self.environment,
                    "FAKE_DOCKER_ENDPOINT_FILE": str(endpoint_file),
                    "FAKE_DOCKER_EXPECTED_CONTEXT": "edge",
                    "DOCKER_CONTEXT": "",
                },
            )
        finally:
            other_socket.close()

        pinned = f"unix://{self.socket_path}"

        self.assertEqual(result.returncode, 0, result.stderr)

        self.assertEqual(
            result.stdout,
            f"{pinned}\n"
            f"False\n"
            f"{pinned}\n"
            f"{pinned}\n"
            f"0\n"
            f"{pinned}\n",
        )

    def test_lock_families_coordinate_across_working_directories(self) -> None:
        checkout_a = self.root / "checkout-a"
        checkout_b = self.root / "checkout-b"

        checkout_a.mkdir()
        checkout_b.mkdir()

        with self.hold_lock("web-image", cwd=checkout_a):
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
                        "FAKE_DOCKER_ENDPOINT": (f"unix://{other_socket_path}"),
                    },
                    cwd=checkout_b,
                )

                self.assertEqual(other_endpoint.returncode, 0, other_endpoint.stderr)
            finally:
                other_socket.close()

        reacquired = self.run_locker("web-image", "--timeout", "0.1", "--", "true", cwd=checkout_b)

        self.assertEqual(reacquired.returncode, 0, reacquired.stderr)

    def test_waiting_can_be_cancelled_without_a_traceback(self) -> None:
        waiter: subprocess.Popen[str] | None = None

        with self.hold_lock("dev-runtime"):
            try:
                inspected = self.root / "waiter-inspected"

                waiter = subprocess.Popen(
                    [sys.executable, str(LOCKER), "dev-runtime", "--", "true"],
                    env={**self.environment, "FAKE_DOCKER_INSPECTED": str(inspected)},
                    text=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                )

                deadline = time.monotonic() + 3

                while not inspected.exists() and (waiter.poll() is None) and (time.monotonic() < deadline):
                    time.sleep(0.01)

                self.assertTrue(inspected.exists())
                waiter.send_signal(signal.SIGINT)
                (_, stderr) = waiter.communicate(timeout=3)

                self.assertEqual(waiter.returncode, 130)
                self.assertIn("was cancelled", stderr)
                self.assertNotIn("Traceback", stderr)
            finally:
                if (waiter is not None) and (waiter.poll() is None):
                    waiter.kill()
                    waiter.wait(timeout=3)

    def test_rejects_endpoint_redirects_and_non_local_contexts(self) -> None:
        for name in (
            "DOCKER_HOST",
            "DOCKER_TLS",
            "DOCKER_TLS_VERIFY",
            "DOCKER_CERT_PATH",
        ):
            with self.subTest(name=name):
                redirected = dict(self.environment, **{name: "1"})
                result = self.run_locker("npm-deps", "--", "true", environment=redirected)

                self.assertEqual(result.returncode, 2)
                self.assertIn(name, result.stderr)

        remote = dict(self.environment, FAKE_DOCKER_ENDPOINT="tcp://docker.example:2376")
        result = self.run_locker("npm-deps", "--", "true", environment=remote)

        self.assertEqual(result.returncode, 2)
        self.assertIn("local Unix socket", result.stderr)

        mismatched = dict(
            self.environment,
            DOCKER_HOST=f"unix://{self.socket_path}",
            NMR_GUI_DOCKER_ENDPOINT_ID="0" * 64,
            DOCKER_CONTEXT="",
        )

        result = self.run_locker("--admit-endpoint", "--", "true", environment=mismatched)

        self.assertEqual(result.returncode, 2)
        self.assertIn("endpoint changed", result.stderr)

    def test_rejects_unknown_family_bad_timeout_and_missing_command(self) -> None:
        cases = [
            ("--admit-endpoint", "--"),
            ("--context", "", "--admit-endpoint", "--", "true"),
            ("--context", "bad/context", "--admit-endpoint", "--", "true"),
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
