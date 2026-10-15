from __future__ import annotations

import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


HELPER = Path(__file__).resolve().parents[1] / "system/api-fixture.py"
SPEC = importlib.util.spec_from_file_location("api_fixture", HELPER)
fixture_tool = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fixture_tool)


class ApiCandidateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.repository = self.root / "repository"
        self.destination = self.root / "extracted"
        self.repository.mkdir()
        self.destination.mkdir()
        self.git("init", "--quiet")

    def git(self, *arguments: str) -> str:
        return subprocess.check_output([
            "git", "-C", str(self.repository), "-c", "user.name=Candidate test",
            "-c", "user.email=candidate@example.invalid", "-c", "commit.gpgSign=false", *arguments
        ], text=True).strip()

    def commit(self) -> str:
        self.git("add", ".")
        self.git("commit", "--quiet", "-m", "Candidate source")
        return self.git("rev-parse", "HEAD")

    def test_captures_selected_commit_without_fixture_or_contract_equality(self) -> None:
        (self.repository / "source.txt").write_text("selected source")
        contract = next(iter(fixture_tool.CONTRACTS.values()))
        (self.repository / contract).parent.mkdir(parents=True)
        (self.repository / contract).write_text("candidate contract differs from the GUI")
        selected = self.commit()
        (self.repository / "source.txt").write_text("newer committed source")
        self.commit()
        (self.repository / "source.txt").write_text("staged source")
        self.git("add", "source.txt")
        (self.repository / "source.txt").write_text("unstaged source")
        (self.repository / "signing.private.json").write_text("untracked private material")

        result = subprocess.run([
            sys.executable, "-I", "-B", str(HELPER),
            "--fixture", str(self.root / "absent-fixture"),
            "--contracts", str(self.root / "absent-contracts"),
            "candidate", "--repository", str(self.repository), "--revision", selected,
            str(self.destination)
        ], capture_output=True, text=True)

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), selected)
        self.assertEqual((self.destination / "source.txt").read_text(), "selected source")
        self.assertEqual((self.destination / contract).read_text(), "candidate contract differs from the GUI")
        self.assertFalse((self.destination / "signing.private.json").exists())
        self.assertFalse((self.root / "absent-fixture").exists())
        self.assertFalse((self.root / "absent-contracts").exists())

    def test_rejects_occupied_destination_and_unsafe_candidate_before_extraction(self) -> None:
        (self.repository / "source.txt").write_text("committed source")
        (self.repository / "link").symlink_to("../outside")
        selected = self.commit()
        with self.assertRaisesRegex(ValueError, "unique file or directory"):
            fixture_tool.capture_candidate(self.repository, selected, self.destination)
        self.assertEqual(list(self.destination.iterdir()), [])
        sentinel = self.destination / "keep"
        sentinel.write_text("existing work")
        with self.assertRaisesRegex(ValueError, "empty directory"):
            fixture_tool.capture_candidate(self.repository, selected, self.destination)
        self.assertEqual(sentinel.read_text(), "existing work")

    def test_unknown_revision_reports_candidate_failure_without_fixture_fallback(self) -> None:
        result = subprocess.run([
            sys.executable, "-I", "-B", str(HELPER), "candidate",
            "--repository", str(self.repository), "--revision", "missing",
            str(self.destination)
        ], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Cannot capture the API candidate", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(list(self.destination.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
