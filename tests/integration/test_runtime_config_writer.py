"""Exercise the runtime config writer as a process, independently of repo shape."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[2] / "docker/containers/shared/write-runtime-config.sh"
VALID_ORIGINS = [
    "https://api.example.test",
    "https://api.example.test:8443",
    "https://127.0.0.1:8000",
    "https://[::1]:8000"
]
INVALID_ORIGINS = [
    "ftp://api.example.test",
    "HTTPS://api.example.test",
    "https://API.example.test",
    "https://api.example.test/",
    "https://api.example.test.",
    "https://api.example.test/v1",
    "https://user:pass@api.example.test",
    "https://api.example.test:443",
    "https://api.example.test:08443",
    "https://api.example.test:70000",
    "https://127.1:8000",
    "https://127.00.0.1:8000",
    "https://256.0.0.1:8000",
    "https://api.123",
    "https://-api.example.test",
    "https://[2001:db8::1]:8000",
    "https://api.example.test\";alert(1)//"
]


class RuntimeConfigWriterTests(unittest.TestCase):
    def setUp(self) -> None:
        workspace = tempfile.TemporaryDirectory(prefix="nmr-runtime-config-")
        self.addCleanup(workspace.cleanup)
        self.output = Path(workspace.name) / "runtime-config.js"

    def run_writer(
        self, origin: str, revision: str = "unadmitted", *, require_https: bool = False
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [str(SCRIPT), str(self.output)],
            env={
                **os.environ,
                "NMR_API_ORIGIN": origin,
                "NMR_GUI_ADMITTED_REVISION": revision,
                "NMR_API_ORIGIN_REQUIRE_HTTPS": "1" if require_https else "0",
            },
            capture_output=True,
            text=True,
            check=False,
        )

    def assert_no_outputs(self) -> None:
        self.assertFalse(self.output.exists())
        self.assertFalse(self.output.with_suffix(".json").exists())

    def assert_config(self, origin: str, revision: str | None) -> None:
        expected = {"nmrApiOrigin": origin, "sourceCommit": revision}
        serialized = json.dumps(expected, separators=(",", ":"))
        self.assertEqual(
            self.output.read_text(),
            f"window.__NMR_GUI_RUNTIME_CONFIG__ = {serialized};\n",
        )
        self.assertEqual(json.loads(self.output.with_suffix(".json").read_text()), expected)

    def test_serializes_canonical_origins_and_unadmitted_revision(self) -> None:
        for origin in [*VALID_ORIGINS, "http://127.0.0.1:8000"]:
            with self.subTest(origin=origin):
                result = self.run_writer(origin)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assert_config(origin, None)

    def test_rejects_invalid_origins_before_writing(self) -> None:
        for origin in INVALID_ORIGINS:
            with self.subTest(origin=origin):
                result = self.run_writer(origin)
                self.assertNotEqual(result.returncode, 0)
                self.assert_no_outputs()

    def test_rejects_http_when_https_is_required(self) -> None:
        result = self.run_writer("http://127.0.0.1:8000", require_https=True)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, "")
        self.assertEqual(
            result.stderr, "NMR_API_ORIGIN must be an HTTPS origin when HTTPS is required.\n"
        )
        self.assert_no_outputs()

    def test_rejects_noncanonical_origin_even_when_https_is_required(self) -> None:
        result = self.run_writer("HTTPS://api.example.test", require_https=True)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(
            result.stderr,
            "NMR_API_ORIGIN must use a canonical HTTP(S) origin with lowercase DNS, IPv4, or [::1].\n",
        )
        self.assert_no_outputs()

    def test_serializes_full_admitted_revisions(self) -> None:
        origin = "https://api.example.test"
        for revision in [
            "0123456789abcdef0123456789abcdef01234567",
            "0123456789abcdef" * 4,
        ]:
            with self.subTest(revision=revision):
                result = self.run_writer(origin, revision)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assert_config(origin, revision)

    def test_rejects_invalid_revisions_before_writing(self) -> None:
        for revision in ["", "0123456", "0123456789ABCDEF0123456789ABCDEF01234567"]:
            with self.subTest(revision=revision):
                result = self.run_writer("https://api.example.test", revision)
                self.assertEqual(result.returncode, 2)
                self.assertIn("Cannot write GUI runtime config", result.stderr)
                self.assert_no_outputs()


if __name__ == "__main__":
    unittest.main()
