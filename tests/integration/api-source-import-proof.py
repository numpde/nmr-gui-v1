"""Prove runtime API source admission with disposable local Git repositories."""

from __future__ import annotations

import importlib.util
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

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
                    [
                        "python3",
                        "-I",
                        "-B",
                        str(HELPER),
                        "candidate",
                        "--repository",
                        str(self.api),
                        "--revision",
                        revision,
                    ],
                    text=True,
                    capture_output=True,
                    check=False,
                )

                self.assertEqual(0, result.returncode, result.stderr)
                self.assertEqual(newer, result.stdout.strip())
                self.assertEqual(self.initial, source.staged_pin(self.root))

    def prepare_update(self) -> tuple[Path, str, Path]:
        candidate_directory = tempfile.TemporaryDirectory(prefix="API source $(error interpreted-path) $ ' ")

        self.addCleanup(candidate_directory.cleanup)
        candidate = Path(candidate_directory.name)

        self.git(candidate, "clone", "--quiet", "--no-hardlinks", str(self.api), ".")
        (candidate / "source.txt").write_text("new API contract")
        candidate_commit = self.commit(candidate)
        artifact = self.root / "app/src/generated/nmr-api/contract.txt"

        artifact.parent.mkdir(parents=True)
        artifact.write_text("old API contract")
        self.commit(self.root)

        return (candidate, candidate_commit, artifact)

    def prepare_cold_update(self, *, empty=False, cached=False) -> tuple[Path, str, Path]:
        prepared = self.prepare_update()

        (self.root / ".gitmodules").write_text(
            f'[submodule "{source.DEPENDENCY}"]\n'
            f'\tpath = {source.DEPENDENCY}\n'
            f'\turl = ssh://unavailable.invalid/API.git\n'
        )

        self.commit(self.root)

        if cached:
            self.git(self.api, "remote", "add", "origin", "ssh://unavailable.invalid/API.git")
            self.git(self.root, "submodule", "init", "--", source.DEPENDENCY)
            self.git(self.root, "submodule", "absorbgitdirs", "--", source.DEPENDENCY)
            self.git(self.root, "submodule", "deinit", "--force", "--", source.DEPENDENCY)
        else:
            shutil.rmtree(self.api)

        if empty and not self.api.exists():
            self.api.mkdir()

        return prepared

    def update_commands(
        self,
        candidate: Path,
        artifact: Path,
        *,
        mounted=False,
        failure=False,
        drift=False,
        cold=False
    ):
        calls = []
        real_run = subprocess.run

        def run(command, **arguments):
            if command[0] != "make":
                return real_run(command, **arguments)

            target = command[-1]

            calls.append(target)

            if target == "guard-api-contract-unmounted":
                if cold:
                    self.assertFalse((self.api / ".git").exists())
                else:
                    self.assertEqual(self.initial, self.git(self.api, "rev-parse", "HEAD"))

                self.assertEqual("old API contract", artifact.read_text())

                if mounted:
                    raise subprocess.CalledProcessError(2, command)
            elif target == "_api-contract/generate":
                self.assertEqual(self.git(candidate, "rev-parse", "HEAD"), self.git(self.api, "rev-parse", "HEAD"))

                for name in ("MAKEFLAGS", "MFLAGS", "MAKEOVERRIDES", "GNUMAKEFLAGS", "MAKEFILES", "API_CONTRACT_ROOT"):
                    self.assertNotIn(name, arguments["env"])

                artifact.write_text((self.api / "source.txt").read_text())

                if drift:
                    self.git(self.api, "checkout", "--quiet", "--detach", self.initial)

                if failure:
                    raise subprocess.CalledProcessError(2, command)
            else:
                self.fail(f"Unexpected Make operation: {target}")

            return subprocess.CompletedProcess(command, 0)

        return (calls, patch.object(source.subprocess, "run", side_effect=run))

    def test_cold_update_announces_local_source_before_writes_and_preserves_git_owners(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update()
        (calls, commands) = self.update_commands(candidate, artifact, cold=True)
        announcement = io.StringIO()
        original_git = source.git

        def announced_git(repository, *arguments):
            if arguments[:2] == ("submodule", "init"):
                self.assertIn("Initializing", announcement.getvalue())
                self.assertIn(str(candidate.resolve()), announcement.getvalue())
                self.assertIn(candidate_commit, announcement.getvalue())

            return original_git(repository, *arguments)

        with commands, redirect_stdout(announcement), patch.object(source, "git", side_effect=announced_git):
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual(["guard-api-contract-unmounted", "_api-contract/generate"], calls)
        self.assertEqual(candidate_commit, self.git(self.api, "rev-parse", "HEAD"))
        self.assertEqual(self.initial, source.staged_pin(self.root))
        self.assertEqual("new API contract", artifact.read_text())
        self.assertTrue((self.api / ".git").is_file())
        self.assertEqual("ssh://unavailable.invalid/API.git", self.git(self.api, "remote", "get-url", "origin"))

        self.assertEqual(
            "ssh://unavailable.invalid/API.git",
            self.git(self.root, "config", "--get", f"submodule.{source.DEPENDENCY}.url"),
        )

        shutil.rmtree(candidate)
        self.assertEqual("new API contract", (self.api / "source.txt").read_text())
        self.assertEqual(candidate_commit, self.git(self.api, "rev-parse", "HEAD"))

    def test_empty_uninitialized_copy_at_current_pin_is_materialized_and_generated(self):
        (candidate, _, artifact) = self.prepare_cold_update(empty=True)

        self.git(candidate, "checkout", "--quiet", "--detach", self.initial)
        (calls, commands) = self.update_commands(candidate, artifact, cold=True)

        with commands:
            source.update(self.root, candidate, self.initial)

        self.assertEqual(["guard-api-contract-unmounted", "_api-contract/generate"], calls)
        self.assertEqual(self.initial, source.select(self.root))
        self.assertEqual("API source", artifact.read_text())

    def test_cold_update_needs_only_the_candidate_objects_in_a_shallow_local_source(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update()
        shallow_directory = tempfile.TemporaryDirectory(prefix="shallow API source ")

        self.addCleanup(shallow_directory.cleanup)
        shallow = Path(shallow_directory.name)

        self.git(self.root, "clone", "--quiet", "--depth", "1", "--", candidate.as_uri(), str(shallow))

        with self.assertRaises(ValueError):
            source.resolve_commit(shallow, self.initial)

        (_, commands) = self.update_commands(shallow, artifact, cold=True)

        with commands:
            source.update(self.root, shallow, candidate_commit)

        self.assertEqual(candidate_commit, source.resolve_commit(self.api, "HEAD"))
        self.assertEqual("new API contract", artifact.read_text())

    def test_local_import_cannot_be_redirected_to_a_network_transport(self):
        (candidate, candidate_commit, artifact) = self.prepare_update()

        self.git(self.api, "config", "url.ssh://unavailable.invalid/API.git.insteadOf", str(candidate.resolve()))
        (_, commands) = self.update_commands(candidate, artifact)

        recovery = io.StringIO()
        with commands, redirect_stderr(recovery), self.assertRaisesRegex(ValueError, "transport.*not allowed"):
            source.update(self.root, candidate, candidate_commit)

        self.assertNotIn("make api-contract/generate", recovery.getvalue())
        self.assertEqual(self.initial, source.resolve_commit(self.api, "HEAD"))
        self.assertEqual(self.initial, source.staged_pin(self.root))
        self.assertEqual("old API contract", artifact.read_text())

    def test_cold_update_preserves_nonempty_uninitialized_work(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update(empty=True)
        foreign = self.api / "retained-work.txt"

        foreign.write_text("work owned elsewhere")
        (calls, commands) = self.update_commands(candidate, artifact, cold=True)

        with commands, self.assertRaises(ValueError):
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual([], calls)
        self.assertEqual("work owned elsewhere", foreign.read_text())
        self.assertEqual("old API contract", artifact.read_text())
        self.assertFalse((self.root / ".git/modules").exists())

    def test_cold_update_refuses_a_mounted_source_before_registering_or_copying(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update()
        (calls, commands) = self.update_commands(candidate, artifact, mounted=True, cold=True)

        with commands, self.assertRaises(subprocess.CalledProcessError):
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual(["guard-api-contract-unmounted"], calls)
        self.assertFalse(self.api.exists())
        self.assertFalse((self.root / ".git/modules").exists())
        self.assertEqual("old API contract", artifact.read_text())

    def test_failure_after_registration_allows_the_same_cold_update_to_retry(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update()
        (calls, commands) = self.update_commands(candidate, artifact, cold=True)
        original_status = self.git(self.root, "status", "--porcelain")
        original_git = source.git

        def failed_clone(repository, *arguments):
            if "clone" in arguments:
                raise OSError("Fixture local clone could not start")

            return original_git(repository, *arguments)

        with commands, patch.object(source, "git", side_effect=failed_clone), self.assertRaises(OSError):
            source.update(self.root, candidate, candidate_commit)

        self.assertFalse(self.api.exists())
        self.assertEqual(original_status, self.git(self.root, "status", "--porcelain"))
        (_, retry_commands) = self.update_commands(candidate, artifact, cold=True)

        with retry_commands:
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual(candidate_commit, source.resolve_commit(self.api, "HEAD"))
        self.assertEqual("new API contract", artifact.read_text())

    def test_missing_copy_does_not_admit_other_gui_or_index_changes(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update()
        (calls, commands) = self.update_commands(candidate, artifact, cold=True)

        with commands:
            unrelated = self.root / "unrelated-work.txt"

            unrelated.write_text("uncommitted work")

            with self.assertRaisesRegex(ValueError, "uncommitted GUI changes"):
                source.update(self.root, candidate, candidate_commit)

            unrelated.unlink()

            self.pin(candidate_commit)

            with self.assertRaisesRegex(ValueError, "uncommitted GUI changes"):
                source.update(self.root, candidate, candidate_commit)

            self.git(self.root, "update-index", "--force-remove", source.DEPENDENCY)

            with self.assertRaisesRegex(ValueError, "uncommitted GUI changes"):
                source.update(self.root, candidate, candidate_commit)

            self.pin(self.initial)

            self.api.symlink_to(candidate, target_is_directory=True)

            with self.assertRaises(ValueError):
                source.update(self.root, candidate, candidate_commit)

            self.assertTrue(self.api.is_symlink())
            self.api.unlink()
            self.api.parent.rmdir()
            self.api.parent.symlink_to(candidate.parent, target_is_directory=True)

            with self.assertRaises(ValueError):
                source.update(self.root, candidate, candidate_commit)

            self.assertTrue(self.api.parent.is_symlink())

        self.assertEqual([], calls)
        self.assertEqual(self.initial, source.staged_pin(self.root))
        self.assertEqual("new API contract", (candidate / "source.txt").read_text())
        self.assertEqual("old API contract", artifact.read_text())
        self.assertFalse((self.root / ".git/modules").exists())

    def test_cold_generation_failure_retains_the_selected_copy_and_generated_evidence(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update()
        (_, commands) = self.update_commands(candidate, artifact, cold=True, failure=True)

        recovery = io.StringIO()
        with commands, redirect_stderr(recovery), self.assertRaises(subprocess.CalledProcessError):
            source.update(self.root, candidate, candidate_commit)

        self.assertIn(candidate_commit, recovery.getvalue())
        self.assertIn("make api-contract/generate", recovery.getvalue())
        self.assertIn("make api-contract/check-generated", recovery.getvalue())
        self.assertEqual(candidate_commit, source.resolve_commit(self.api, "HEAD"))
        self.assertEqual("new API contract", artifact.read_text())
        self.assertEqual(self.initial, source.staged_pin(self.root))
        self.assertEqual("ssh://unavailable.invalid/API.git", self.git(self.api, "remote", "get-url", "origin"))

    def test_deinitialized_copy_reuses_git_metadata_before_importing_the_candidate(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update(cached=True)
        (_, commands) = self.update_commands(candidate, artifact, cold=True)

        with commands:
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual(candidate_commit, source.resolve_commit(self.api, "HEAD"))
        self.assertTrue((self.api / ".git").is_file())
        self.assertEqual(self.initial, source.staged_pin(self.root))
        self.assertEqual("new API contract", artifact.read_text())
        self.assertEqual("ssh://unavailable.invalid/API.git", self.git(self.api, "remote", "get-url", "origin"))

    def test_deinitialized_copy_preserves_uncommitted_staged_api_work(self):
        (candidate, candidate_commit, artifact) = self.prepare_cold_update(cached=True)
        cached_git = self.root / self.git(self.root, "rev-parse", "--git-path", f"modules/{source.DEPENDENCY}")

        staged_blob = self.git(
            self.root,
            f"--git-dir={cached_git}",
            "hash-object",
            "-w",
            "--stdin",
            input="uncommitted API work"
        )

        self.git(
            self.root,
            f"--git-dir={cached_git}",
            "update-index",
            "--cacheinfo",
            f"100644,{staged_blob},source.txt"
        )

        staged_before = self.git(self.root, f"--git-dir={cached_git}", "diff", "--cached", "--raw", "HEAD")
        (calls, commands) = self.update_commands(candidate, artifact, cold=True)

        with commands, self.assertRaisesRegex(ValueError, "staged changes"):
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual(["guard-api-contract-unmounted"], calls)
        self.assertFalse((self.api / ".git").exists())

        self.assertEqual(
            staged_before,
            self.git(self.root, f"--git-dir={cached_git}", "diff", "--cached", "--raw", "HEAD")
        )

        self.assertEqual("old API contract", artifact.read_text())

    def test_update_uses_exact_local_commit_before_generation_and_leaves_reviewable_changes(self):
        (candidate, candidate_commit, artifact) = self.prepare_update()
        (calls, commands) = self.update_commands(candidate, artifact)
        source_before = self.git(candidate, "status", "--porcelain")

        with (
            commands,
            patch.dict(
                os.environ,
                {
                    "MAKEFLAGS": "API_CONTRACT_ROOT=foreign",
                    "MAKEOVERRIDES": "API_CONTRACT_ROOT=foreign",
                    "GNUMAKEFLAGS": "API_CONTRACT_ROOT=foreign",
                    "MAKEFILES": "foreign",
                    "API_CONTRACT_ROOT": "foreign",
                },
            ),
        ):
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual(["guard-api-contract-unmounted", "_api-contract/generate"], calls)
        self.assertEqual("new API contract", artifact.read_text())
        self.assertEqual(candidate_commit, self.git(self.api, "rev-parse", "HEAD"))
        self.assertEqual(self.initial, source.staged_pin(self.root))
        self.assertIn(source.DEPENDENCY, self.git(self.root, "status", "--porcelain"))
        self.assertEqual(source_before, self.git(candidate, "status", "--porcelain"))

    def test_invalid_revision_dirty_inputs_and_live_consumers_cannot_mutate_the_dependency(self):
        (candidate, candidate_commit, artifact) = self.prepare_update()
        (calls, commands) = self.update_commands(candidate, artifact, mounted=True)

        with commands:
            for revision in ("HEAD", candidate_commit[:12], self.initial):
                with self.subTest(revision=revision), self.assertRaises(ValueError):
                    source.update(self.root, candidate, revision)

            self.assertEqual([], calls)
            (candidate / "source.txt").write_text("uncommitted API input")

            with self.assertRaisesRegex(ValueError, "source changes"):
                source.update(self.root, candidate, candidate_commit)

            self.git(candidate, "restore", "source.txt")
            artifact.write_text("uncommitted GUI input")

            with self.assertRaisesRegex(ValueError, "uncommitted GUI changes"):
                source.update(self.root, candidate, candidate_commit)

            artifact.write_text("old API contract")
            self.assertEqual([], calls)

            with self.assertRaises(subprocess.CalledProcessError):
                source.update(self.root, candidate, candidate_commit)

        self.assertEqual(["guard-api-contract-unmounted"], calls)
        self.assertEqual(self.initial, self.git(self.api, "rev-parse", "HEAD"))
        self.assertEqual("old API contract", artifact.read_text())

    def test_generation_failure_retains_candidate_and_generated_evidence(self):
        (candidate, candidate_commit, artifact) = self.prepare_update()
        (calls, commands) = self.update_commands(candidate, artifact, failure=True)

        recovery = io.StringIO()
        with commands, redirect_stderr(recovery), self.assertRaises(subprocess.CalledProcessError):
            source.update(self.root, candidate, candidate_commit)

        self.assertIn(candidate_commit, recovery.getvalue())
        self.assertIn("make api-contract/generate", recovery.getvalue())
        self.assertIn("make api-contract/check-generated", recovery.getvalue())
        self.assertEqual(["guard-api-contract-unmounted", "_api-contract/generate"], calls)
        self.assertEqual(candidate_commit, self.git(self.api, "rev-parse", "HEAD"))
        self.assertEqual("new API contract", artifact.read_text())
        self.assertEqual(self.initial, source.staged_pin(self.root))

    def test_current_pin_is_a_noop_without_engine_or_generation(self):
        calls = []
        real_run = subprocess.run

        def run(command, **arguments):
            calls.append(command[0])

            return real_run(command, **arguments)

        with patch.object(source.subprocess, "run", side_effect=run):
            source.update(self.root, self.api, self.initial)

        self.assertNotIn("make", calls)
        self.assertEqual("", self.git(self.root, "status", "--porcelain"))

    def test_uncooperative_source_drift_cannot_be_reported_as_a_prepared_revision(self):
        (candidate, candidate_commit, artifact) = self.prepare_update()
        (calls, commands) = self.update_commands(candidate, artifact, drift=True)

        with commands, self.assertRaisesRegex(ValueError, "selected commit"):
            source.update(self.root, candidate, candidate_commit)

        self.assertEqual(["guard-api-contract-unmounted", "_api-contract/generate"], calls)
        self.assertEqual(self.initial, self.git(self.api, "rev-parse", "HEAD"))

    def test_make_receipt_aliases_preserve_literal_cli_inputs_and_refuse_ambient_values(self):
        probe = self.root / "tmp/probe.json"

        probe.parent.mkdir()
        marker = self.root / "tmp/expanded"
        repository = f"API source ' $$(touch {marker}) $(error interpreted-path)"
        revision = "$(error interpreted-revision) $(touch " + str(marker) + ")"

        source_arguments = [
            f"CANDIDATE_API_REVISION={revision}",
            f"NMR_API_REPO={repository}",
            "NMR_GUI_API_UPDATE_REVISION=spoof",
            "NMR_GUI_API_UPDATE_REPOSITORY=spoof",
        ]

        environment = {**os.environ, "API_SOURCE_UPDATE_PROBE": str(probe)}

        for name in ("MAKEFLAGS", "MAKEOVERRIDES", "MFLAGS", "CANDIDATE_API_REVISION", "NMR_API_REPO"):
            environment.pop(name, None)

        for target in (
            "api-source/update",
            *(
                f"integration/{topology}/api-source/update"
                for topology in ("dev-local", "dev", "web")
            ),
        ):
            command = [
                "make",
                "--no-print-directory",
                "-C",
                str(ROOT),
                target,
                f"LOCAL_DOCKER_LOCK=python3 {ROOT}/tests/integration/api-source-update-probe.py",
                f"HOST_TOOLS=python3 {ROOT}/tests/integration/api-source-update-probe.py",
            ]

            invalid = subprocess.run(
                command,
                env={**environment, "CANDIDATE_API_REVISION": revision, "NMR_API_REPO": repository},
                text=True,
                capture_output=True,
            )

            self.assertNotEqual(0, invalid.returncode)
            self.assertIn("command-line assignments", invalid.stderr)
            self.assertFalse(probe.exists())

            valid = subprocess.run(
                [*command, *source_arguments],
                env=environment,
                text=True,
                capture_output=True,
            )

            self.assertEqual(0, valid.returncode, valid.stderr)
            received = json.loads(probe.read_text())

            self.assertEqual(revision, received["revision"])
            self.assertEqual(repository, received["repository"])
            self.assertIn("npm-deps-worktree", received["argv"])
            self.assertIn("_api-source/update-with-npm-lock", received["argv"])
            self.assertFalse(marker.exists())
            probe.unlink()

        nested = subprocess.run(
            [*command, *source_arguments],
            env={**environment, "API_SOURCE_UPDATE_EXECUTE": "1"},
            text=True,
            capture_output=True,
        )

        self.assertNotEqual(0, nested.returncode)
        self.assertIn("Cannot update API source: Git could not read API source", nested.stderr)
        self.assertIn(repository, nested.stderr)
        nested_handoff = json.loads(probe.read_text())

        self.assertIn("npm-deps", nested_handoff["argv"])
        self.assertEqual(revision, nested_handoff["revision"])
        self.assertEqual(repository, nested_handoff["repository"])
        self.assertFalse(marker.exists())

    def test_optional_candidate_inputs_are_admitted_before_any_runtime_handoff(self):
        probe = self.root / "candidate-handoff.json"
        environment = {**os.environ, "API_SOURCE_UPDATE_PROBE": str(probe)}

        for name in ("MAKEFLAGS", "MAKEOVERRIDES", "MFLAGS", "CANDIDATE_API_REVISION", "NMR_API_REPO"):
            environment.pop(name, None)

        for target in (
            "guard-api-candidate-input",
            "tests/signed-job-lifecycle",
            "tests/signed-upload-lifecycle",
            "tests/signed-invitation-projects",
            "dev/api",
        ):
            for (revision, origin, admitted) in (
                (None, None, True),
                ("a" * 40, "command line", True),
                ("$(error interpreted-revision)", "command line", True),
                ("", "command line", False),
                ("a" * 40, "environment", False),
                ("", "environment", False),
            ):
                with self.subTest(target=target, revision=revision, origin=origin):
                    probe.unlink(missing_ok=True)

                    command = [
                        "make",
                        "--no-print-directory",
                        "-C",
                        str(ROOT),
                        target,
                        f"LOCAL_DOCKER_LOCK=python3 {ROOT}/tests/integration/api-source-update-probe.py",
                    ]

                    candidate_environment = environment.copy()

                    if origin == "command line":
                        command.append(f"CANDIDATE_API_REVISION={revision}")
                    elif origin == "environment":
                        candidate_environment["CANDIDATE_API_REVISION"] = revision

                    result = subprocess.run(
                        command,
                        env=candidate_environment,
                        text=True,
                        capture_output=True,
                    )

                    self.assertEqual(admitted, result.returncode == 0, result.stderr)
                    self.assertEqual(admitted and (target != "guard-api-candidate-input"), probe.exists())

                    if not admitted:
                        self.assertIn("nonempty Make command-line assignment", result.stderr)

    def test_worktree_owner_retains_the_selected_source_while_generation_is_pending(self):
        (candidate, candidate_commit, artifact) = self.prepare_update()

        (self.root / "tmp").mkdir()

        (self.root / "Makefile").write_text(
            f"guard-api-contract-unmounted:\n"
            f"\t@true\n"
            f"_api-contract/generate:\n"
            f"\t@python3 -I -B {ROOT}/tests/integration/api-source-update-probe.py fixture-generation\n"
        )

        self.commit(self.root)
        lock = ROOT / "docker/operations/with-local-docker-lock.py"

        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as daemon:
            endpoint = self.root / "tmp/daemon.sock"

            daemon.bind(str(endpoint))

            environment = {
                **os.environ,
                "DOCKER_HOST": f"unix://{endpoint}",
                "NMR_GUI_DOCKER_ENDPOINT_ID": hashlib.sha256(os.fsencode(str(endpoint))).hexdigest(),
            }

            for name in ("DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"):
                environment.pop(name, None)

            command = [
                "python3",
                "-I",
                "-B",
                str(lock),
                "npm-deps-worktree",
                "--timeout",
                "1",
                "--",
                "python3",
                "-I",
                "-B",
                str(lock),
                "npm-deps",
                "--timeout",
                "1",
                "--",
                "python3",
                "-I",
                "-B",
                str(HELPER),
                "--root",
                str(self.root),
                "update",
                "--repository",
                str(candidate),
                "--revision",
                candidate_commit,
            ]

            writer = subprocess.Popen(
                command,
                env=environment,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                start_new_session=True,
            )

            try:
                deadline = time.monotonic() + 3

                while not (self.root / "tmp/generation-started").exists():
                    if (writer.poll() is not None) or (time.monotonic() >= deadline):
                        self.fail("Source preparation did not reach the blocked generator")

                    time.sleep(0.02)

                competing = subprocess.run(command, env=environment, text=True, capture_output=True, timeout=3)

                self.assertEqual(2, competing.returncode, competing.stderr)
                self.assertIn("npm-deps-worktree", competing.stderr)
                self.assertIn("Timed out", competing.stderr)
                self.assertEqual(candidate_commit, self.git(self.api, "rev-parse", "HEAD"))
                self.assertEqual("old API contract", artifact.read_text())
                (self.root / "tmp/release-generation").touch()
                (output, errors) = writer.communicate(timeout=3)

                self.assertEqual(0, writer.returncode, errors)
                self.assertIn(candidate_commit, output)
                self.assertEqual("new API contract", artifact.read_text())
                refused = subprocess.run(command, env=environment, text=True, capture_output=True, timeout=3)

                self.assertNotEqual(0, refused.returncode)
                self.assertIn("uncommitted GUI changes", refused.stderr)
                self.assertEqual(candidate_commit, self.git(self.api, "rev-parse", "HEAD"))
            finally:
                (self.root / "tmp/release-generation").touch()

                try:
                    writer.communicate(timeout=3)
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(writer.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass

                    writer.communicate(timeout=3)


if __name__ == "__main__":
    unittest.main()
