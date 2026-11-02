from __future__ import annotations

import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest


HELPER = Path(__file__).resolve().parents[1] / "system/api-fixture.py"
SPEC = importlib.util.spec_from_file_location("api_fixture", HELPER)
fixture_tool = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fixture_tool)
REVISION = "a" * 40


class ApiFixtureTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.fixture = self.root / "fixture"
        self.contracts = self.root / "contracts"
        self.destination = self.root / "extracted"
        for directory in (self.fixture, self.contracts, self.destination):
            directory.mkdir()
        for local in fixture_tool.CONTRACTS:
            (self.contracts / local).write_bytes(local.encode())
        self.write_archive()

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def write_receipt(self) -> None:
        (self.fixture / "receipt.json").write_text(json.dumps({
            "repository": fixture_tool.UPSTREAM,
            "sha256": hashlib.sha256((self.fixture / "source.tar.gz").read_bytes()).hexdigest(),
        }))

    def write_archive(self, extra: list[tarfile.TarInfo] = (), revision: str | None = REVISION) -> None:
        with tarfile.open(self.fixture / "source.tar.gz", "w:gz", format=tarfile.PAX_FORMAT,
                          pax_headers={} if revision is None else {"comment": revision}) as archive:
            for local, remote in fixture_tool.CONTRACTS.items():
                content = local.encode()
                member = tarfile.TarInfo(remote)
                member.size = len(content)
                archive.addfile(member, io.BytesIO(content))
            for member in extra:
                archive.addfile(member, io.BytesIO(b""))
        self.write_receipt()

    def test_verified_extraction_preserves_contract_bytes(self) -> None:
        self.assertEqual(fixture_tool.extract(self.fixture, self.contracts, self.destination), REVISION)
        for local, remote in fixture_tool.CONTRACTS.items():
            self.assertEqual((self.destination / remote).read_bytes(), (self.contracts / local).read_bytes())

    def test_changed_archive_fails_before_extraction(self) -> None:
        with (self.fixture / "source.tar.gz").open("ab") as archive:
            archive.write(b"changed")
        with self.assertRaisesRegex(ValueError, "checksum"):
            fixture_tool.extract(self.fixture, self.contracts, self.destination)
        self.assertEqual(list(self.destination.iterdir()), [])

    def test_malformed_receipts_are_rejected(self) -> None:
        original = json.loads((self.fixture / "receipt.json").read_text())
        for field, value in (("sha256", 42), ("repository", "another/repository")):
            with self.subTest(field=field, value=value):
                (self.fixture / "receipt.json").write_text(json.dumps({**original, field: value}))
                with self.assertRaises(ValueError):
                    fixture_tool.extract(self.fixture, self.contracts, self.destination)
                self.assertEqual(list(self.destination.iterdir()), [])

    def test_missing_or_invalid_archive_revision_is_rejected(self) -> None:
        for revision in (None, "", "main"):
            with self.subTest(revision=revision):
                self.write_archive(revision=revision)
                with self.assertRaisesRegex(ValueError, "full commit"):
                    fixture_tool.extract(self.fixture, self.contracts, self.destination)
                self.assertEqual(list(self.destination.iterdir()), [])

    def test_unsafe_members_fail_even_with_matching_checksum(self) -> None:
        for name, kind in (("../escape", tarfile.REGTYPE), ("/escape", tarfile.REGTYPE),
                           ("link", tarfile.SYMTYPE), ("link", tarfile.LNKTYPE),
                           ("pipe", tarfile.FIFOTYPE),
                           (next(iter(fixture_tool.CONTRACTS.values())), tarfile.REGTYPE)):
            with self.subTest(name=name, kind=kind):
                member = tarfile.TarInfo(name)
                member.type = kind
                member.linkname = "../escape" if kind in (tarfile.SYMTYPE, tarfile.LNKTYPE) else ""
                self.write_archive([member])
                with self.assertRaises(ValueError):
                    fixture_tool.extract(self.fixture, self.contracts, self.destination)
                self.assertEqual(list(self.destination.iterdir()), [])
                self.assertFalse((self.root / "escape").exists())

    def test_contract_drift_and_nonempty_destinations_preserve_existing_files(self) -> None:
        local = next(iter(fixture_tool.CONTRACTS))
        (self.contracts / local).write_bytes(b"new GUI contract")
        with self.assertRaisesRegex(ValueError, "differs"):
            fixture_tool.extract(self.fixture, self.contracts, self.destination)
        self.assertEqual(list(self.destination.iterdir()), [])
        sentinel = self.destination / "keep"
        sentinel.write_bytes(b"existing work")
        with self.assertRaisesRegex(ValueError, "empty directory"):
            fixture_tool.extract(self.fixture, self.contracts, self.destination)
        self.assertEqual(sentinel.read_bytes(), b"existing work")

    def test_truncated_archive_reports_the_blocked_cli_operation(self) -> None:
        (self.fixture / "source.tar.gz").write_bytes(b"\x1f\x8b\x08\x00")
        self.write_receipt()
        result = subprocess.run([
            sys.executable, "-I", "-B", str(HELPER), "--fixture", str(self.fixture),
            "--contracts", str(self.contracts), "extract", str(self.destination)
        ], capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Cannot extract the API fixture", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(list(self.destination.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
