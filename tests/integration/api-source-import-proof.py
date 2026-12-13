"""Prove runtime API source admission with disposable local Git repositories."""

from __future__ import annotations

import importlib.util
import hashlib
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

    def update_commands(self, candidate: Path, artifact: Path, *, mounted=False, failure=False, drift=False):
        calls = []
        real_run = subprocess.run

        def run(command, **arguments):
            if command[0] != "make":
                return real_run(command, **arguments)

            target = command[-1]

            calls.append(target)

            if target == "guard-api-contract-unmounted":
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

        with commands, self.assertRaises(subprocess.CalledProcessError):
            source.update(self.root, candidate, candidate_commit)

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
