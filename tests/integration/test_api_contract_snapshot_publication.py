from __future__ import annotations

import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLISHER = REPO_ROOT / "docker" / "operations" / "publish-api-contract-snapshots.sh"
FAKE_MV = REPO_ROOT / "tests" / "integration" / "fake-mv-publication.py"
FAKE_MKTEMP = REPO_ROOT / "tests" / "integration" / "fake-signalling-mktemp.py"
FAKE_FAILING_MKTEMP = (
    REPO_ROOT / "tests" / "integration" / "fake-failing-mktemp.sh"
)
FAKE_RM = REPO_ROOT / "tests" / "integration" / "fake-rm-publication.py"
PUBLIC_SNAPSHOT = "nmr_api_public.v1.json"
SIGNING_SNAPSHOT = "user_private_signing.v1.schema.json"
TARGET_BACKUP_MOVE = 1
CANDIDATE_PUBLICATION_MOVE = 2
FIRST_ROLLBACK_MOVE = 3


class ApiContractSnapshotPublicationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.candidate = self.root / "candidate"
        self.target = self.root / "api-contract"
        self.candidate.mkdir()
        self.target.mkdir()
        self.write_pair(self.candidate, b"new-public", b"new-signing")

    def tearDown(self) -> None:
        self.temporary.cleanup()

    @staticmethod
    def write_pair(directory: Path, public: bytes, signing: bytes) -> None:
        (directory / PUBLIC_SNAPSHOT).write_bytes(public)
        (directory / SIGNING_SNAPSHOT).write_bytes(signing)

    def read_pair(self, directory: Path) -> tuple[bytes | None, bytes | None]:
        self.assertTrue(directory.is_dir(), f"snapshot directory is missing: {directory}")

        def read(name: str) -> bytes | None:
            path = directory / name
            return path.read_bytes() if path.exists() else None

        return read(PUBLIC_SNAPSHOT), read(SIGNING_SNAPSHOT)

    def start_publisher(
        self,
        *,
        fail_moves: tuple[int, ...] = (),
        mutate_before_failure: bool = False,
        block_moves: tuple[int, ...] = (),
        fail_prior_cleanup: bool = False,
        fail_prior_allocation: bool = False,
        signal_before_prior_path_assignment: bool = False,
    ) -> subprocess.Popen[str]:
        environment = dict(os.environ)
        if fail_moves or block_moves:
            bin_dir = self.root / "bin"
            bin_dir.mkdir(exist_ok=True)
            fake_mv = bin_dir / "mv"
            fake_mv.unlink(missing_ok=True)
            fake_mv.symlink_to(FAKE_MV)
            count_path = self.root / "mv-count"
            count_path.unlink(missing_ok=True)
            environment.update(
                {
                    "PATH": f"{bin_dir}:{environment['PATH']}",
                    "REAL_MV": shutil.which("mv", path=os.environ["PATH"]) or "/bin/mv",
                    "FAKE_MV_COUNT": str(count_path),
                    "FAKE_MV_FAIL_CALLS": ",".join(str(move) for move in fail_moves),
                    "FAKE_MV_MUTATE": "1" if mutate_before_failure else "0",
                    "FAKE_MV_BLOCK_CALLS": ",".join(
                        str(move) for move in block_moves
                    ),
                    "FAKE_MV_BLOCKED": str(self.root / "mv-blocked"),
                }
            )
        if fail_prior_cleanup:
            bin_dir = self.root / "bin"
            bin_dir.mkdir(exist_ok=True)
            fake_rm = bin_dir / "rm"
            fake_rm.unlink(missing_ok=True)
            fake_rm.symlink_to(FAKE_RM)
            environment.update(
                {
                    "PATH": f"{bin_dir}:{environment['PATH']}",
                    "REAL_RM": shutil.which("rm", path=os.environ["PATH"]) or "/bin/rm",
                }
            )
        if fail_prior_allocation:
            bin_dir = self.root / "bin"
            bin_dir.mkdir(exist_ok=True)
            fake_mktemp = bin_dir / "mktemp"
            fake_mktemp.unlink(missing_ok=True)
            fake_mktemp.symlink_to(FAKE_FAILING_MKTEMP)
            environment["PATH"] = f"{bin_dir}:{environment['PATH']}"
        if signal_before_prior_path_assignment:
            bin_dir = self.root / "bin"
            bin_dir.mkdir(exist_ok=True)
            fake_mktemp = bin_dir / "mktemp"
            fake_mktemp.unlink(missing_ok=True)
            fake_mktemp.symlink_to(FAKE_MKTEMP)
            environment.update(
                {
                    "PATH": f"{bin_dir}:{environment['PATH']}",
                    "REAL_MKTEMP": shutil.which("mktemp", path=os.environ["PATH"])
                    or "/usr/bin/mktemp",
                }
            )
        return subprocess.Popen(
            ["/bin/sh", str(PUBLISHER), str(self.candidate), str(self.target)],
            env=environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )

    def run_publisher(
        self,
        *,
        fail_moves: tuple[int, ...] = (),
        mutate_before_failure: bool = False,
        fail_prior_cleanup: bool = False,
    ) -> subprocess.CompletedProcess[str]:
        process = self.start_publisher(
            fail_moves=fail_moves,
            mutate_before_failure=mutate_before_failure,
            fail_prior_cleanup=fail_prior_cleanup,
        )
        stdout, stderr = process.communicate()
        return subprocess.CompletedProcess(
            process.args, process.returncode, stdout, stderr
        )

    def assert_no_prior_snapshots(self) -> None:
        self.assertEqual(list(self.root.glob(".api-contract-prior.*")), [])

    def test_publishes_the_complete_candidate_pair(self) -> None:
        prior_pairs = (
            (b"old-public", b"old-signing"),
            (b"old-public", None),
            (None, b"old-signing"),
            (None, None),
        )
        for prior_pair in prior_pairs:
            with self.subTest(prior_pair=prior_pair):
                shutil.rmtree(self.candidate, ignore_errors=True)
                shutil.rmtree(self.target, ignore_errors=True)
                self.candidate.mkdir()
                self.target.mkdir()
                self.write_pair(self.candidate, b"new-public", b"new-signing")
                if prior_pair[0] is not None:
                    (self.target / PUBLIC_SNAPSHOT).write_bytes(prior_pair[0])
                if prior_pair[1] is not None:
                    (self.target / SIGNING_SNAPSHOT).write_bytes(prior_pair[1])

                result = self.run_publisher()

                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(
                    self.read_pair(self.target), (b"new-public", b"new-signing")
                )
                self.assertFalse(self.candidate.exists())
                self.assert_no_prior_snapshots()

    def test_restores_every_prior_pair_when_candidate_publication_fails(self) -> None:
        prior_pairs = (
            (b"old-public", b"old-signing"),
            (b"old-public", None),
            (None, b"old-signing"),
            (None, None),
        )
        for prior_pair in prior_pairs:
            for fail_move in (TARGET_BACKUP_MOVE, CANDIDATE_PUBLICATION_MOVE):
                for mutate_before_failure in (False, True):
                    with self.subTest(
                        prior_pair=prior_pair,
                        fail_move=fail_move,
                        mutate_before_failure=mutate_before_failure,
                    ):
                        self.assert_failed_publication_restores_pair(
                            prior_pair,
                            fail_move=fail_move,
                            mutate_before_failure=mutate_before_failure,
                        )

    def assert_failed_publication_restores_pair(
        self,
        prior_pair: tuple[bytes | None, bytes | None],
        *,
        fail_move: int,
        mutate_before_failure: bool,
    ) -> None:
        shutil.rmtree(self.candidate, ignore_errors=True)
        shutil.rmtree(self.target, ignore_errors=True)
        self.candidate.mkdir()
        self.target.mkdir()
        self.write_pair(self.candidate, b"new-public", b"new-signing")
        if prior_pair[0] is not None:
            (self.target / PUBLIC_SNAPSHOT).write_bytes(prior_pair[0])
        if prior_pair[1] is not None:
            (self.target / SIGNING_SNAPSHOT).write_bytes(prior_pair[1])

        result = self.run_publisher(
            fail_moves=(fail_move,),
            mutate_before_failure=mutate_before_failure,
        )

        move_count_path = self.root / "mv-count"
        move_count = (
            move_count_path.read_text(encoding="utf-8").strip()
            if move_count_path.exists()
            else "missing"
        )
        self.assertNotEqual(
            result.returncode,
            0,
            f"move count: {move_count}\n{result.stderr}",
        )
        self.assertEqual(self.read_pair(self.target), prior_pair)
        self.assertEqual(
            self.read_pair(self.candidate),
            (b"new-public", b"new-signing"),
        )
        self.assert_no_prior_snapshots()

    def test_retains_prior_snapshots_when_rollback_fails(self) -> None:
        self.write_pair(self.target, b"old-public", b"old-signing")

        result = self.run_publisher(
            fail_moves=(CANDIDATE_PUBLICATION_MOVE, FIRST_ROLLBACK_MOVE)
        )

        self.assertNotEqual(result.returncode, 0)
        retained_roots = list(self.root.glob(".api-contract-prior.*"))
        self.assertEqual(len(retained_roots), 1)
        self.assertEqual(
            self.read_pair(retained_roots[0] / "previous"),
            (b"old-public", b"old-signing"),
        )
        self.assertIn(str(retained_roots[0]), result.stderr)

    def test_accepts_a_completed_rollback_that_reported_failure(self) -> None:
        self.write_pair(self.target, b"old-public", b"old-signing")

        result = self.run_publisher(
            fail_moves=(CANDIDATE_PUBLICATION_MOVE, FIRST_ROLLBACK_MOVE),
            mutate_before_failure=True,
        )

        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(
            self.read_pair(self.target), (b"old-public", b"old-signing")
        )
        self.assertEqual(
            self.read_pair(self.candidate), (b"new-public", b"new-signing")
        )
        self.assert_no_prior_snapshots()

    def test_reports_cleanup_failure_after_publication(self) -> None:
        self.write_pair(self.target, b"old-public", b"old-signing")

        result = self.run_publisher(fail_prior_cleanup=True)

        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(
            self.read_pair(self.target), (b"new-public", b"new-signing")
        )
        retained_roots = list(self.root.glob(".api-contract-prior.*"))
        self.assertEqual(len(retained_roots), 1)
        self.assertIn("publication completed", result.stderr)
        self.assertIn(str(retained_roots[0]), result.stderr)
        self.assertNotIn("rollback failed", result.stderr)

    def test_sigterm_before_commit_restores_the_prior_pair(self) -> None:
        self.write_pair(self.target, b"old-public", b"old-signing")
        blocked_path = self.root / "mv-blocked"
        process = self.start_publisher(block_moves=(CANDIDATE_PUBLICATION_MOVE,))
        deadline = time.monotonic() + 5
        while not blocked_path.exists() and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertTrue(blocked_path.exists(), "second publication move did not block")

        os.killpg(process.pid, signal.SIGTERM)
        _, stderr = process.communicate(timeout=5)

        self.assertEqual(process.returncode, 143, stderr)
        self.assertEqual(
            self.read_pair(self.target), (b"old-public", b"old-signing")
        )
        self.assertEqual(
            self.read_pair(self.candidate), (b"new-public", b"new-signing")
        )
        self.assert_no_prior_snapshots()

    def test_sigterm_before_prior_path_assignment_removes_the_created_directory(
        self,
    ) -> None:
        process = self.start_publisher(signal_before_prior_path_assignment=True)

        _, stderr = process.communicate(timeout=5)

        self.assertEqual(process.returncode, 143, stderr)
        self.assertEqual(
            self.read_pair(self.candidate), (b"new-public", b"new-signing")
        )
        self.assertEqual(self.read_pair(self.target), (None, None))
        self.assert_no_prior_snapshots()

    def test_failed_prior_allocation_does_not_invent_retained_state(self) -> None:
        process = self.start_publisher(fail_prior_allocation=True)

        _, stderr = process.communicate(timeout=5)

        self.assertEqual(process.returncode, 1, stderr)
        self.assertNotIn("rollback is incomplete", stderr)
        self.assertNotIn("prior snapshots remain", stderr)
        self.assertEqual(
            self.read_pair(self.candidate), (b"new-public", b"new-signing")
        )
        self.assertEqual(self.read_pair(self.target), (None, None))
        self.assert_no_prior_snapshots()

    def test_rejects_a_symlinked_target_directory(self) -> None:
        target_alias = self.root / "api-contract-alias"
        target_alias.symlink_to(self.target, target_is_directory=True)
        for alias_argument in (str(target_alias), f"{target_alias}/"):
            with self.subTest(alias_argument=alias_argument):
                result = subprocess.run(
                    ["/bin/sh", str(PUBLISHER), str(self.candidate), alias_argument],
                    text=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    check=False,
                )

                self.assertEqual(result.returncode, 2)
                self.assertIn("must not be symlinks", result.stderr)
                self.assertEqual(
                    self.read_pair(self.candidate), (b"new-public", b"new-signing")
                )
                self.assertEqual(self.read_pair(self.target), (None, None))


if __name__ == "__main__":
    unittest.main()
