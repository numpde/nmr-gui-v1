"""Prove runtime API source admission with disposable local Git repositories."""

from __future__ import annotations

import importlib.util
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
HELPER = ROOT / "docker/operations/api-source.py"
SPEC = importlib.util.spec_from_file_location("api_source", HELPER)
source = importlib.util.module_from_spec(SPEC)

SPEC.loader.exec_module(source)


class ApiSourceTests(unittest.TestCase):
    def setUp(self) -> None:
        temporary = tempfile.TemporaryDirectory()

        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.api = self.root / source.DEPENDENCY

        self.api.mkdir(parents=True)
        self.git(self.root, "init", "--quiet")
        self.git(self.api, "init", "--quiet")
        (self.api / "source.txt").write_text("API source")
        self.initial = self.commit(self.api)

        self.pin(self.initial)
        (self.root / ".gitignore").write_text("tmp/\n")
        self.commit(self.root)

    def git(self, repository: Path, *arguments: str, input: str | None = None) -> str:
        return (
            subprocess
            .check_output(
                [
                    "git",
                    "-C",
                    str(repository),
                    "-c",
                    "user.name=Source proof",
                    "-c",
                    "user.email=source@example.invalid",
                    "-c",
                    "commit.gpgSign=false",
                    *arguments,
                ],
                input=input,
                text=True,
            )
            .strip()
        )

    def commit(self, repository: Path) -> str:
        self.git(repository, "add", ".")
        self.git(repository, "commit", "--quiet", "-m", "Synthetic source")

        return self.git(repository, "rev-parse", "HEAD")

    def pin(self, commit: str) -> None:
        self.git(self.root, "update-index", "--add", "--cacheinfo", f"160000,{commit},{source.DEPENDENCY}")

    def update_source(self) -> str:
        public = self.api / "source.txt"

        public.write_bytes(b"new public schema")
        commit = self.commit(self.api)

        self.pin(commit)

        return commit

    def test_admits_clean_recorded_pin(self) -> None:
        self.assertEqual(self.initial, source.select(self.root))

    def test_rejects_wrong_checkout_and_each_source_dirt_kind(self) -> None:
        newer = self.update_source()

        self.pin(self.initial)

        with self.assertRaisesRegex(ValueError, "selected commit"):
            source.select(self.root)

        self.pin(newer)
        public = self.api / "source.txt"

        public.write_bytes(b"unstaged source")

        with self.assertRaisesRegex(ValueError, "source changes"):
            source.select(self.root)

        self.git(self.api, "add", ".")

        with self.assertRaisesRegex(ValueError, "source changes"):
            source.select(self.root)

        self.git(self.api, "reset", "--hard", "HEAD")
        (self.api / "untracked").write_text("untracked source")

        with self.assertRaisesRegex(ValueError, "source changes"):
            source.select(self.root)

    def test_uninitialized_checkout_and_missing_pin_object_fail(self) -> None:
        shutil.rmtree(self.api)

        with self.assertRaisesRegex(ValueError, "submodule update --init"):
            source.select(self.root)

        self.api.mkdir()
        self.git(self.api, "init", "--quiet")

        with self.assertRaisesRegex(ValueError, "Git could not read"):
            source.select(self.root)

    def test_conflicted_gitlink_cannot_select_a_default(self) -> None:
        self.git(self.root, "update-index", "--force-remove", source.DEPENDENCY)

        self.git(
            self.root,
            "update-index",
            "--index-info",
            input=(f"160000 {self.initial} 1\t{source.DEPENDENCY}\n"
                f"160000 {self.initial} 2\t{source.DEPENDENCY}\n"),
        )

        with self.assertRaisesRegex(ValueError, "stage-zero gitlink"):
            source.select(self.root)

    def test_clean_candidate_is_admitted_without_changing_the_pin(self) -> None:
        newer = self.update_source()
        self.pin(self.initial)

        for revision in (newer, "HEAD"):
            with self.subTest(revision=revision):
                result = subprocess.run(
                    ["python3", "-I", "-B", str(HELPER), "candidate", "--repository", str(self.api), "--revision", revision],
                    text=True,
                    capture_output=True,
                    check=False,
                )

                self.assertEqual(0, result.returncode, result.stderr)
                self.assertEqual(newer, result.stdout.strip())
                self.assertEqual(self.initial, source.staged_pin(self.root))


if __name__ == "__main__":
    unittest.main()
