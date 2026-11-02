from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLISHER = REPO_ROOT / "docker" / "operations" / "publish-api-contract-artifacts.sh"
FAKE_CP = REPO_ROOT / "tests" / "integration" / "fake-cp-publication.py"
PUBLIC_SNAPSHOT = "nmr_api_public.v1.json"
SIGNING_SNAPSHOT = "user_private_signing.v2.schema.json"
LEGACY_SIGNING_SNAPSHOT = "user_private_signing.v1.schema.json"


class ApiContractArtifactPublicationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.candidate = self.root / "candidate"
        self.target = self.root / "target"
        self.candidate_contract = self.candidate / "api-contract"
        self.candidate_generated = self.candidate / "app/src/generated/nmr-api"
        self.target_contract = self.target / "api-contract"
        self.target_generated = self.target / "app/src/generated/nmr-api"
        self.candidate_fixture = self.candidate / "tests/system/fixtures/nmr-api"
        self.target_fixture = self.target / "tests/system/fixtures/nmr-api"
        for directory in (
            self.candidate_contract,
            self.candidate_generated,
            self.target_contract,
            self.target_generated,
            self.candidate_fixture,
            self.target_fixture,
        ):
            directory.mkdir(parents=True)
        self.write_candidate()
        for name in ("source.tar.gz", "receipt.json"):
            (self.target_fixture / name).write_bytes(b"old")

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def write_candidate(self) -> None:
        (self.candidate_contract / PUBLIC_SNAPSHOT).write_bytes(b"new-public")
        (self.candidate_contract / SIGNING_SNAPSHOT).write_bytes(b"new-signing")
        (self.candidate_contract / LEGACY_SIGNING_SNAPSHOT).write_bytes(b"new-legacy-signing")
        (self.candidate_generated / "operations.ts").write_bytes(b"new-operations")
        (self.candidate_generated / "validators.js").write_bytes(b"new-validators")
        for name in ("source.tar.gz", "receipt.json"):
            (self.candidate_fixture / name).write_bytes(f"new-{name}".encode())

    def run_publisher(
        self, environment: dict[str, str] | None = None
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["/bin/sh", str(PUBLISHER), str(self.candidate), str(self.target)],
            env=environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

    def assert_published(self) -> None:
        for name in ("source.tar.gz", "receipt.json"):
            self.assertEqual((self.target_fixture / name).read_bytes(), f"new-{name}".encode())
        self.assertEqual(
            (self.target_contract / PUBLIC_SNAPSHOT).read_bytes(), b"new-public"
        )
        self.assertEqual(
            (self.target_contract / SIGNING_SNAPSHOT).read_bytes(), b"new-signing"
        )
        self.assertEqual((self.target_contract / LEGACY_SIGNING_SNAPSHOT).read_bytes(), b"new-legacy-signing")
        self.assertEqual(
            {path.name: path.read_bytes() for path in self.target_generated.iterdir()},
            {
                "operations.ts": b"new-operations",
                "validators.js": b"new-validators",
            },
        )

    def test_publishes_the_complete_candidate_and_removes_stale_generated_files(self) -> None:
        (self.target_contract / PUBLIC_SNAPSHOT).write_bytes(b"old-public")
        (self.target_contract / SIGNING_SNAPSHOT).write_bytes(b"old-signing")
        (self.target_generated / "obsolete.js").write_bytes(b"obsolete")

        result = self.run_publisher()

        self.assertEqual(result.returncode, 0, result.stderr)
        self.assert_published()
        self.assertTrue(self.candidate.is_dir(), "publication must not consume its proof")

    def test_rerun_converges_after_each_copy_failure(self) -> None:
        fake_bin = self.root / "bin"
        fake_bin.mkdir()
        fake_cp = fake_bin / "cp"
        fake_cp.symlink_to(FAKE_CP)
        real_cp = subprocess.check_output(["sh", "-c", "command -v cp"], text=True).strip()

        for failure in range(1, 8):
            for mutate in (False, True):
                with self.subTest(failure=failure, mutate=mutate):
                    for directory in (self.target_contract, self.target_generated):
                        for path in directory.iterdir():
                            path.unlink()
                    for name in ("source.tar.gz", "receipt.json"):
                        (self.target_fixture / name).write_bytes(b"old")
                    count_file = self.root / f"count-{failure}-{mutate}"
                    environment = {
                        **os.environ,
                        "PATH": f"{fake_bin}:{os.environ['PATH']}",
                        "REAL_CP": real_cp,
                        "FAKE_CP_COUNT": str(count_file),
                        "FAKE_CP_FAIL_AT": str(failure),
                        "FAKE_CP_MUTATE": "1" if mutate else "0",
                    }

                    failed = self.run_publisher(environment)

                    self.assertNotEqual(failed.returncode, 0)
                    self.assertIn("may be partially refreshed", failed.stderr)
                    repaired = self.run_publisher()
                    self.assertEqual(repaired.returncode, 0, repaired.stderr)
                    self.assert_published()

    def test_verification_rejects_a_copy_that_claims_success_without_copying(self) -> None:
        fake_bin = self.root / "bin"
        fake_bin.mkdir()
        fake_cp = fake_bin / "cp"
        fake_cp.symlink_to(FAKE_CP)
        real_cp = subprocess.check_output(["sh", "-c", "command -v cp"], text=True).strip()

        result = self.run_publisher(
            {
                **os.environ,
                "PATH": f"{fake_bin}:{os.environ['PATH']}",
                "REAL_CP": real_cp,
                "FAKE_CP_CORRUPT": "1",
            }
        )

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("may be partially refreshed", result.stderr)

    def test_rejects_unsafe_candidate_and_target_entries_before_writing(self) -> None:
        unsafe = self.candidate_generated / "unsafe.js"
        unsafe.symlink_to(self.candidate_generated / "operations.ts")

        result = self.run_publisher()

        self.assertEqual(result.returncode, 2)
        self.assertIn("non-regular entry", result.stderr)
        self.assertIn(str(unsafe), result.stderr)
        self.assertEqual(list(self.target_contract.iterdir()), [])
        self.assertEqual(list(self.target_generated.iterdir()), [])

    def test_rejects_an_unowned_snapshot_entry(self) -> None:
        (self.target_contract / "surprise.json").write_bytes(b"surprise")

        result = self.run_publisher()

        self.assertEqual(result.returncode, 2)
        self.assertIn("unexpected snapshot entry", result.stderr)
        self.assertIn(str(self.target_contract / "surprise.json"), result.stderr)


if __name__ == "__main__":
    unittest.main()
