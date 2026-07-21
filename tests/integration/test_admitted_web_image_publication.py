from __future__ import annotations

import json
import os
from pathlib import Path
import signal
import shutil
import subprocess
import tempfile
import time
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLISHER = (
    REPO_ROOT / "docker" / "operations" / "publish-admitted-web-image.sh"
)
FAKE_DOCKER = REPO_ROOT / "tests" / "integration" / "fake-docker-publication.py"
REVISION_LABEL = "io.github.numpde.nmr-gui.web-admitted-revision"
PUBLICATION_LABEL = "io.github.numpde.nmr-gui.web-publication"
REVISION = "a" * 40
CANDIDATE = "nmr-gui/web:candidate-test"
FINAL = f"nmr-gui/web:admitted-test-{REVISION}"
CANDIDATE_ID = f"sha256:{'1' * 64}"
PRIOR_ID = f"sha256:{'2' * 64}"
FOREIGN_ID = f"sha256:{'3' * 64}"

class AdmittedWebImagePublicationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.bin_dir = self.root / "bin"
        self.bin_dir.mkdir()
        self.docker = self.bin_dir / "docker"
        self.docker.symlink_to(FAKE_DOCKER)
        self.state_path = self.root / "docker-state.json"
        self.environment = {
            **os.environ,
            "PATH": f"{self.bin_dir}:{os.environ['PATH']}",
            "FAKE_DOCKER_STATE": str(self.state_path),
            "FAKE_CANDIDATE_IMAGE": CANDIDATE,
            "FAKE_FINAL_IMAGE": FINAL,
            "FAKE_FOREIGN_ID": FOREIGN_ID,
            "FAKE_RECEIPT_LABEL": PUBLICATION_LABEL,
            "WEB_ADMITTED_REVISION_LABEL": REVISION_LABEL,
            "WEB_PUBLICATION_LABEL": PUBLICATION_LABEL,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def write_state(
        self,
        *,
        fault: str = "",
        prior: bool = False,
        publication: str = FINAL,
    ) -> None:
        references = {CANDIDATE: CANDIDATE_ID}
        if prior:
            references[FINAL] = PRIOR_ID
        self.state_path.write_text(
            json.dumps(
                {
                    "events": [],
                    "fault": fault,
                    "images": {
                        CANDIDATE_ID: {
                            "labels": {
                                REVISION_LABEL: REVISION,
                                PUBLICATION_LABEL: publication,
                            }
                        },
                        PRIOR_ID: {"labels": {}},
                        FOREIGN_ID: {"labels": {}},
                    },
                    "references": references,
                    "tagged": False,
                }
            ),
            encoding="utf-8",
        )

    def read_state(self) -> dict[str, object]:
        return json.loads(self.state_path.read_text(encoding="utf-8"))

    def run_publisher(self) -> subprocess.CompletedProcess[str]:
        publisher, work_dir = self.snapshot_publisher()
        result = subprocess.run(
            ["/bin/sh", str(publisher), CANDIDATE, FINAL, REVISION, str(work_dir)],
            env=self.environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )
        self.assertFalse(work_dir.exists())
        return result

    def snapshot_publisher(self) -> tuple[Path, Path]:
        work_dir = Path(tempfile.mkdtemp(dir=self.root))
        publisher = (
            work_dir / "source" / "docker" / "operations"
            / "publish-admitted-web-image.sh"
        )
        publisher.parent.mkdir(parents=True)
        shutil.copy2(PUBLISHER, publisher)
        return publisher, work_dir

    def assert_candidate_removed(self) -> None:
        references = self.read_state()["references"]
        self.assertNotIn(CANDIDATE, references)

    def test_publishes_with_or_without_a_prior_final_tag(self) -> None:
        for prior in (False, True):
            with self.subTest(prior=prior):
                self.write_state(prior=prior)
                result = self.run_publisher()

                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(
                    self.read_state()["references"].get(FINAL), CANDIDATE_ID
                )
                self.assert_candidate_removed()

    def test_rejects_the_candidate_before_touching_the_final_tag(self) -> None:
        self.write_state(prior=True, publication="nmr-gui/web:wrong")
        result = self.run_publisher()

        self.assertEqual(result.returncode, 2)
        self.assertEqual(self.read_state()["references"].get(FINAL), PRIOR_ID)
        self.assert_candidate_removed()

    def test_startup_failure_reclaims_the_candidate_and_work_directory(self) -> None:
        self.write_state(prior=True)
        publisher, work_dir = self.snapshot_publisher()
        environment = dict(self.environment)
        del environment["WEB_PUBLICATION_LABEL"]

        result = subprocess.run(
            ["/bin/sh", str(publisher), CANDIDATE, FINAL, REVISION, str(work_dir)],
            env=environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

        self.assertEqual(result.returncode, 2)
        self.assertEqual(self.read_state()["references"].get(FINAL), PRIOR_ID)
        self.assert_candidate_removed()
        self.assertFalse(work_dir.exists())

    def test_tag_failure_preserves_the_prior_state(self) -> None:
        for prior in (False, True):
            with self.subTest(prior=prior):
                self.write_state(fault="fail-tag-before-mutation", prior=prior)
                result = self.run_publisher()

                self.assertEqual(result.returncode, 2)
                expected = PRIOR_ID if prior else None
                self.assertEqual(self.read_state()["references"].get(FINAL), expected)
                self.assert_candidate_removed()

    def test_rolls_back_a_tag_command_that_mutates_then_fails(self) -> None:
        for prior in (False, True):
            with self.subTest(prior=prior):
                self.write_state(fault="mutate-then-fail-tag", prior=prior)
                result = self.run_publisher()

                self.assertEqual(result.returncode, 2)
                expected = PRIOR_ID if prior else None
                self.assertEqual(self.read_state()["references"].get(FINAL), expected)
                self.assert_candidate_removed()

    def test_rolls_back_failed_final_receipt_verification(self) -> None:
        for prior in (False, True):
            with self.subTest(prior=prior):
                self.write_state(fault="wrong-final-receipt", prior=prior)
                result = self.run_publisher()

                self.assertEqual(result.returncode, 2)
                expected = PRIOR_ID if prior else None
                self.assertEqual(self.read_state()["references"].get(FINAL), expected)
                self.assert_candidate_removed()

    def test_does_not_overwrite_an_interfering_final_tag(self) -> None:
        self.write_state(fault="interfere-on-final-lookup", prior=True)
        result = self.run_publisher()

        self.assertEqual(result.returncode, 2)
        self.assertEqual(self.read_state()["references"].get(FINAL), FOREIGN_ID)
        self.assertIn("refusing rollback", result.stderr)
        self.assert_candidate_removed()

    def test_committed_publication_defers_candidate_cleanup_failure(self) -> None:
        self.write_state(fault="fail-candidate-removal", prior=True)
        result = self.run_publisher()

        self.assertEqual(result.returncode, 0, result.stderr)
        references = self.read_state()["references"]
        self.assertEqual(references.get(FINAL), CANDIDATE_ID)
        self.assertEqual(references.get(CANDIDATE), CANDIDATE_ID)
        self.assertIn("candidate cleanup is deferred", result.stderr)

    def test_sigterm_after_tagging_rolls_back_and_preserves_signal_status(self) -> None:
        self.write_state(fault="block-after-tag", prior=True)
        publisher, work_dir = self.snapshot_publisher()
        process = subprocess.Popen(
            ["/bin/sh", str(publisher), CANDIDATE, FINAL, REVISION, str(work_dir)],
            env=self.environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )
        try:
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                state = self.read_state()
                if "tagged" in state["events"]:
                    break
                if process.poll() is not None:
                    self.fail("Publisher exited before the fake tag operation blocked.")
                time.sleep(0.01)
            else:
                self.fail("Publisher did not reach the post-tag signal window.")
            os.killpg(process.pid, signal.SIGTERM)
            _, stderr = process.communicate(timeout=5)
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=5)

        self.assertEqual(process.returncode, 143, stderr)
        self.assertEqual(self.read_state()["references"].get(FINAL), PRIOR_ID)
        self.assert_candidate_removed()
        self.assertFalse(work_dir.exists())

    def test_sigterm_after_commit_preserves_the_committed_effect(self) -> None:
        self.write_state(fault="block-candidate-removal", prior=True)
        publisher, work_dir = self.snapshot_publisher()
        process = subprocess.Popen(
            ["/bin/sh", str(publisher), CANDIDATE, FINAL, REVISION, str(work_dir)],
            env=self.environment,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        )
        try:
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                state = self.read_state()
                if "candidate-removal" in state["events"]:
                    break
                if process.poll() is not None:
                    self.fail("Publisher exited before committed cleanup blocked.")
                time.sleep(0.01)
            else:
                self.fail("Publisher did not reach committed cleanup.")
            os.killpg(process.pid, signal.SIGTERM)
            _, stderr = process.communicate(timeout=5)
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=5)

        self.assertEqual(process.returncode, 0, stderr)
        references = self.read_state()["references"]
        self.assertEqual(references.get(FINAL), CANDIDATE_ID)
        self.assertEqual(references.get(CANDIDATE), CANDIDATE_ID)
        self.assertFalse(work_dir.exists())


if __name__ == "__main__":
    unittest.main()
