"""Exercise fixture refresh with real Git, on the host that owns the checkout."""
from __future__ import annotations

import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile


HELPER = Path(__file__).resolve().parents[1] / "system/api-fixture.py"
spec = importlib.util.spec_from_file_location("api_fixture", HELPER)
fixture_tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture_tool)


def main() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        repository, fixture, contracts, destination = (root / name for name in ("api", "fixture", "contracts", "extracted"))
        for directory in (repository, contracts, destination):
            directory.mkdir()
        for local, remote in fixture_tool.CONTRACTS.items():
            source = repository / remote
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_bytes(local.encode())
            (contracts / local).write_bytes(local.encode())
        (repository / "source.txt").write_bytes(b"committed source")
        subprocess.run(["git", "init", "--quiet", str(repository)], check=True)
        subprocess.run(["git", "-C", str(repository), "add", "."], check=True)
        subprocess.run([
            "git", "-C", str(repository), "-c", "user.name=Fixture proof",
            "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgSign=false",
            "commit", "--quiet", "-m", "Fixture source"
        ], check=True)
        revision = subprocess.check_output(["git", "-C", str(repository), "rev-parse", "HEAD"], text=True).strip()
        (repository / "source.txt").write_bytes(b"unsaved source")
        (repository / "signing.private.json").write_bytes(b"untracked credential fixture")
        assert fixture_tool.update(fixture, contracts, repository, revision) == revision
        archive = (fixture / "source.tar.gz").read_bytes()
        receipt = (fixture / "receipt.json").read_bytes()
        fixture_tool.update(fixture, contracts, repository, revision)
        assert (fixture / "source.tar.gz").read_bytes() == archive, "Repeated imports must be deterministic."
        assert (fixture / "receipt.json").read_bytes() == receipt
        fixture_tool.extract(fixture, contracts, destination)
        assert (destination / "source.txt").read_bytes() == b"committed source"
        assert not (destination / "signing.private.json").exists()
        (contracts / next(iter(fixture_tool.CONTRACTS))).write_bytes(b"mismatched contract")
        try:
            fixture_tool.update(fixture, contracts, repository, revision)
        except ValueError:
            pass
        else:
            raise AssertionError("Contract mismatch must block fixture publication.")
        assert (fixture / "source.tar.gz").read_bytes() == archive
        assert (fixture / "receipt.json").read_bytes() == receipt


if __name__ == "__main__":
    main()
    subprocess.run([sys.executable, "-I", "-B", str(Path(__file__).with_name("api-candidate-import-proof.py"))], check=True)
