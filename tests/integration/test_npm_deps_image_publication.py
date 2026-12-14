from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

from publication_signal import terminate_after_publication_event


REPO_ROOT = Path(__file__).resolve().parents[2]
PUBLISHER = REPO_ROOT / "docker/operations/publish-npm-deps-image.sh"
FAKE_DOCKER = REPO_ROOT / "tests/integration/fake-docker-publication.py"
FINGERPRINT_LABEL = "io.github.numpde.nmr-gui.npm-deps-build-fingerprint"
FINGERPRINT = "a" * 64
CANDIDATE = "nmr-gui/npm-deps:building-test"
FINAL = f"nmr-gui/npm-deps:inputs-{FINGERPRINT}"
CANDIDATE_ID = f"sha256:{'1' * 64}"
PRIOR_ID = f"sha256:{'2' * 64}"
FOREIGN_ID = f"sha256:{'3' * 64}"


class NpmDepsImagePublicationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.bin_dir = self.root / "bin"

        self.bin_dir.mkdir()
        (self.bin_dir / "docker").symlink_to(FAKE_DOCKER)
        self.state_path = self.root / "docker-state.json"
        self.commit_marker = self.root / "publication-committed"

        self.environment = {
            **os.environ,
            "PATH": f"{self.bin_dir}:{os.environ['PATH']}",
            "FAKE_DOCKER_STATE": str(self.state_path),
            "FAKE_CANDIDATE_IMAGE": CANDIDATE,
            "FAKE_FINAL_IMAGE": FINAL,
            "FAKE_FOREIGN_ID": FOREIGN_ID,
            "FAKE_CURRENT_FINGERPRINT": FINGERPRINT,
            "NPM_DEPS_BUILD_FINGERPRINT_LABEL": FINGERPRINT_LABEL,
        }

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def write_state(
        self,
        *,
        fault: str = "",
        prior: bool = False,
        candidate_receipt: str = FINGERPRINT,
    ) -> None:
        self.commit_marker.unlink(missing_ok=True)
        references = {CANDIDATE: CANDIDATE_ID}

        if prior:
            references[FINAL] = PRIOR_ID

        self.state_path.write_text(
            json.dumps(
                {
                    "events": [],
                    "fault": fault,
                    "images": {
                        CANDIDATE_ID: {"labels": {FINGERPRINT_LABEL: candidate_receipt}},
                        PRIOR_ID: {"labels": {}},
                        FOREIGN_ID: {"labels": {}},
                    },
                    "references": references,
                    "tagged": False,
                }
            ),
            encoding="utf-8",
        )

    def read_references(self) -> dict[str, str]:
        return json.loads(self.state_path.read_text(encoding="utf-8"))["references"]

    def publisher_command(self) -> list[str]:
        return [
            str(PUBLISHER),
            CANDIDATE,
            FINAL,
            FINGERPRINT,
            str(REPO_ROOT),
            "node-image@test",
            str(FAKE_DOCKER),
            str(self.commit_marker),
        ]

    def run_publisher(self, **environment: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            self.publisher_command(),
            env={**self.environment, **environment},
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            check=False,
        )

    def assert_rolled_back(self, *, prior: bool) -> None:
        references = self.read_references()

        self.assertEqual(references.get(FINAL), PRIOR_ID if prior else None)
        self.assertEqual(references.get(CANDIDATE), CANDIDATE_ID)
        self.assertFalse(self.commit_marker.exists())

    def test_publishes_with_or_without_a_prior_final_tag(self) -> None:
        for prior in (False, True):
            with self.subTest(prior=prior):
                self.write_state(prior=prior)
                result = self.run_publisher()

                self.assertEqual(result.returncode, 0, result.stderr)
                references = self.read_references()

                self.assertEqual(references.get(FINAL), CANDIDATE_ID)
                self.assertEqual(references.get(CANDIDATE), CANDIDATE_ID)
                self.assertTrue(self.commit_marker.exists())

    def test_rejects_a_candidate_without_the_expected_receipt(self) -> None:
        self.write_state(prior=True, candidate_receipt="b" * 64)
        result = self.run_publisher()

        self.assertEqual(result.returncode, 2)
        self.assert_rolled_back(prior=True)

    def test_rolls_back_each_failure_after_tagging(self) -> None:
        cases = (
            ("mutate-then-fail-tag", False, {}),
            ("mutate-then-fail-tag", True, {}),
            ("", True, {"FAKE_CURRENT_FINGERPRINT": "b" * 64}),
        )

        for (fault, prior, environment) in cases:
            with self.subTest(fault=fault, prior=prior, environment=environment):
                self.write_state(fault=fault, prior=prior)
                result = self.run_publisher(**environment)

                self.assertEqual(result.returncode, 2)
                self.assert_rolled_back(prior=prior)

    def test_receipt_admission_belongs_to_the_captured_image_before_publication(self) -> None:
        self.write_state(fault="replace-candidate-after-lookup", prior=True, candidate_receipt="invalid")
        state = json.loads(self.state_path.read_text())
        state["images"][FOREIGN_ID]["labels"] = {FINGERPRINT_LABEL: FINGERPRINT}

        self.state_path.write_text(json.dumps(state))
        result = self.run_publisher()

        self.assertEqual(2, result.returncode, result.stderr)
        state = json.loads(self.state_path.read_text())

        self.assertNotIn(
            "tagged",
            state["events"],
            "A replacement tag must not admit the captured image before publication."
        )

        self.assertEqual(PRIOR_ID, state["references"].get(FINAL))
        self.assertEqual(FOREIGN_ID, state["references"].get(CANDIDATE))
        self.assertFalse(self.commit_marker.exists())

    def test_a_replaced_candidate_tag_does_not_invalidate_the_captured_image(self) -> None:
        self.write_state(fault="replace-candidate-after-lookup", prior=True)
        result = self.run_publisher()

        self.assertEqual(0, result.returncode, result.stderr)
        references = self.read_references()

        self.assertEqual(CANDIDATE_ID, references.get(FINAL))
        self.assertEqual(FOREIGN_ID, references.get(CANDIDATE))
        self.assertTrue(self.commit_marker.exists())

    def test_does_not_overwrite_an_interfering_final_tag(self) -> None:
        self.write_state(fault="interfere-on-final-lookup", prior=True)
        result = self.run_publisher()

        self.assertEqual(result.returncode, 2)
        self.assertEqual(self.read_references().get(FINAL), FOREIGN_ID)
        self.assertIn("refusing rollback", result.stderr)
        self.assertFalse(self.commit_marker.exists())

    def test_sigterm_after_tagging_rolls_back_and_preserves_signal_status(self) -> None:
        self.write_state(fault="block-after-tag", prior=True)

        (returncode, stderr) = terminate_after_publication_event(
            self.publisher_command(),
            self.environment,
            self.state_path,
            "tagged",
        )

        self.assertEqual(returncode, 143, stderr)
        self.assert_rolled_back(prior=True)


if __name__ == "__main__":
    unittest.main()
