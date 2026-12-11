"""Host-operator regressions for Git checkout and rehearsal cleanup ownership."""
from __future__ import annotations

import json
import os
from pathlib import Path
import shutil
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
        self.checkout = self.root / "operator"
        self.checkout.mkdir()
        self.scratch = self.root / "scratch"
        self.scratch.mkdir()
        self.calls = self.root / "calls.jsonl"
        self.real_git = shutil.which("git")
        self.assertIsNotNone(self.real_git)
        self.environment = {
            **os.environ,
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
            "DOCKER_CONTEXT": "rehearsal-fixture",
            "API_CONTRACT_ROOT": str(self.root / "missing-contracts"),
            "TMPDIR": str(self.scratch),
            "REHEARSAL_REAL_GIT": self.real_git,
            "REHEARSAL_REAL_RM": shutil.which("rm"),
            "REHEARSAL_CALL_LOG": str(self.calls),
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
        return subprocess.run(["sh", str(SCRIPT)], cwd=self.checkout,
                              env={**self.environment, **environment},
                              text=True, capture_output=True, timeout=20)

    def recorded(self) -> list[dict]:
        if not self.calls.exists():
            return []
        return [json.loads(line) for line in self.calls.read_text().splitlines()]

    def test_dirty_checkout_performs_no_runtime_or_daemon_operations(self) -> None:
        (self.checkout / "uncommitted").touch()
        result = self.run_rehearsal()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("requires a clean source checkout", result.stderr)
        self.assertEqual(self.recorded(), [])

    def test_host_tool_failure_only_runs_the_preflight(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_HOST_TOOLS="1")
        self.assertNotEqual(result.returncode, 0)
        calls = self.recorded()
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0]["tool"], "make")
        self.assertIn("guard-host-output-tools", calls[0]["args"])

    def test_partial_clone_failure_only_cleans_its_files(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_CLONE="1")
        self.assertEqual(result.returncode, 128)
        self.assertEqual(len(self.recorded()), 1)
        self.assertIn("guard-host-output-tools", self.recorded()[0]["args"])
        self.assertEqual(list(self.scratch.iterdir()), [])

    def test_post_clone_failure_cleans_only_the_private_runtime_scope(self) -> None:
        result = self.run_rehearsal()
        self.assertNotEqual(result.returncode, 0)
        downs = [call for call in self.recorded() if any(
            argument.endswith("/down") for argument in call["args"])]
        self.assertEqual(len(downs), 4)
        for call in downs:
            self.assertNotEqual(Path(call["cwd"]), self.checkout)
            self.assertTrue(Path(call["cwd"]).is_relative_to(self.scratch))
        self.assertEqual(list(self.scratch.iterdir()), [])

    def test_partial_clone_cleanup_failure_retains_path_and_original_status(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_CLONE="1", REHEARSAL_FAIL_REMOVE="1")
        self.assertEqual(result.returncode, 128)
        self.assertIn("workspace cleanup failed", result.stderr)
        retained = list(self.scratch.iterdir())
        self.assertEqual(len(retained), 1)
        self.assertIn(str(retained[0]), result.stderr)
        self.assertFalse(any(call["tool"] == "docker" for call in self.recorded()))

    def test_cleanup_failure_retains_the_private_workspace_and_reports_it(self) -> None:
        result = self.run_rehearsal(REHEARSAL_FAIL_DOWN="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Runtime rehearsal cleanup failed", result.stderr)
        self.assertEqual(len(list(self.scratch.iterdir())), 1)


if __name__ == "__main__":
    unittest.main()
