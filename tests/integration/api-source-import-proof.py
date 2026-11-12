"""Prove source admission and refresh publication with disposable local Git repositories."""
from __future__ import annotations

import importlib.util
import os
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
        (self.root / "api-contract").mkdir()
        for local, remote in source.CONTRACTS.items():
            path = self.api / remote
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(local.encode())
            (self.root / "api-contract" / local).write_bytes(local.encode())
        self.initial = self.commit(self.api)
        self.pin(self.initial)
        (self.root / ".gitignore").write_text(".make/\n")
        self.commit(self.root)

    def git(self, repository: Path, *arguments: str, input: str | None = None) -> str:
        return subprocess.check_output([
            "git", "-C", str(repository), "-c", "user.name=Source proof",
            "-c", "user.email=source@example.invalid", "-c", "commit.gpgSign=false", *arguments
        ], input=input, text=True).strip()

    def commit(self, repository: Path) -> str:
        self.git(repository, "add", ".")
        self.git(repository, "commit", "--quiet", "-m", "Synthetic source")
        return self.git(repository, "rev-parse", "HEAD")

    def pin(self, commit: str) -> None:
        self.git(self.root, "update-index", "--add", "--cacheinfo", f"160000,{commit},{source.DEPENDENCY}")

    def update_source(self) -> str:
        public = self.api / next(iter(source.CONTRACTS.values()))
        public.write_bytes(b"new public schema")
        commit = self.commit(self.api)
        self.pin(commit)
        return commit

    def test_admits_clean_recorded_pin_and_all_supported_contracts(self) -> None:
        self.assertEqual(source.select(self.root), self.initial)
        self.assertEqual(source.check(self.root), self.initial)

    def test_rejects_wrong_checkout_and_each_source_dirt_kind(self) -> None:
        newer = self.update_source()
        self.pin(self.initial)
        with self.assertRaisesRegex(ValueError, "selected commit"):
            source.select(self.root)
        self.pin(newer)
        public = self.api / next(iter(source.CONTRACTS.values()))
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
        self.git(self.root, "update-index", "--index-info", input=(
            f"160000 {self.initial} 1\t{source.DEPENDENCY}\n"
            f"160000 {self.initial} 2\t{source.DEPENDENCY}\n"
        ))
        with self.assertRaisesRegex(ValueError, "stage-zero gitlink"):
            source.select(self.root)

    def test_default_contract_drift_fails_but_clean_candidate_is_admitted(self) -> None:
        newer = self.update_source()
        with self.assertRaisesRegex(ValueError, "differs from staged API commit"):
            source.check(self.root)
        result = subprocess.run([
            "python3", "-I", "-B", str(HELPER), "candidate",
            "--repository", str(self.api), "--revision", newer
        ], text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), newer)
        with self.assertRaisesRegex(ValueError, "Staged API pin changed"):
            source.select(self.root, expected=self.initial)

    def prepare_refresh(self) -> None:
        operations = self.root / "docker/operations"
        operations.mkdir(parents=True)
        shutil.copy(HELPER, operations / "api-source.py")
        generated = self.root / "app/src/generated/nmr-api"
        generated.mkdir(parents=True)
        (generated / "operations.ts").write_text("old generated client")
        fake_compose = self.root / "fake-compose"
        fake_compose.write_text('''#!/bin/bash
set -eu
case "$*" in
  *'api-contract-generate'*)
    cp "$API_CONTRACT_SOURCE_DIR/nmr_api_public.v1.json" "$API_CONTRACT_GENERATED_DIR/operations.ts" ;;
  *'unit-tests'*)
    if [[ ${CHANGE_PIN:-0} == 1 ]]; then
      git update-index --cacheinfo "160000,$OLD_PIN,upstream/nmr-api"
    fi
    if [[ ${CHANGE_ARTIFACT:-0} == 1 ]]; then
      printf 'concurrent edit' > app/src/generated/nmr-api/operations.ts
    fi ;;
esac
''')
        fake_compose.chmod(0o755)
        fake_bin = self.root / "bin"
        fake_bin.mkdir()
        docker = fake_bin / "docker"
        docker.write_text("#!/bin/sh\nexit 0\n")
        docker.chmod(0o755)
        makefile = self.root / "Makefile"
        makefile.write_text(f'''SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
include {ROOT}/docker/operations/make/configuration.mk
include {ROOT}/docker/operations/make/api-contract.mk
ENSURE_NPM_DEPS_IMAGE = :
ASSERT_PROJECT_RETIRED = :
ASSERT_PROJECT_OWNERSHIP = :
SELECT_HOST_OUTPUT_IDENTITY = container_uid=1000; container_gid=1000
ARM_TEMP_ALLOCATION_SIGNALS = :
ALLOCATE_OWNED_TEMP = $(1)=$$(mktemp $(2))
FINAL_IMAGE_ENV =
API_CONTRACT_GENERATE_COMPOSE = ./fake-compose
TESTS_UNIT_COMPOSE = ./fake-compose
API_CONTRACT_ARTIFACT_PUBLISHER = sh {ROOT}/docker/operations/publish-api-contract-artifacts.sh
''')
        self.commit(self.root)

    def refresh(self, **environment: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run([
            "make", "--no-print-directory", "__api-contract/update-from-api-repo"
        ], cwd=self.root, env={**os.environ, "PATH": f"{self.root / 'bin'}:{os.environ['PATH']}",
                              "OLD_PIN": self.initial, **environment}, text=True, capture_output=True)

    def test_refresh_reads_staged_commit_and_publishes_snapshots_and_generator_output(self) -> None:
        self.prepare_refresh()
        newer = self.update_source()
        result = self.refresh()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(source.check(self.root), newer)
        self.assertEqual((self.root / "app/src/generated/nmr-api/operations.ts").read_bytes(), b"new public schema")
        self.assertEqual(self.git(self.root, "diff", "--cached", "--name-only"), source.DEPENDENCY)
        self.assertFalse(any((self.root / ".make/api-contract-update").iterdir()))

    def assert_publication_blocked(self, change: str, message: str) -> None:
        self.prepare_refresh()
        self.update_source()
        result = self.refresh(**{change: "1"})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(message, result.stderr)
        self.assertEqual((self.root / "api-contract/nmr_api_public.v1.json").read_bytes(), b"nmr_api_public.v1.json")

    def test_changed_pin_blocks_publication_of_captured_source(self) -> None:
        self.assert_publication_blocked("CHANGE_PIN", "Staged API pin changed")

    def test_changed_artifact_blocks_publication_of_captured_source(self) -> None:
        self.assert_publication_blocked("CHANGE_ARTIFACT", "artifacts changed")


if __name__ == "__main__":
    unittest.main()
