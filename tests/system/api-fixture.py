"""Materialize verified fixture or explicitly selected candidate API source."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import gzip
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import tempfile


ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "tests/system/fixtures/nmr-api"
UPSTREAM = "numpde/nmr-api-v1"
CONTRACTS = {
    "nmr_api_public.v1.json": "nmr_api/public/openapi/openapi.v1.json",
    "user_private_signing.v1.schema.json": "nmr_api/security/user_private_signing_schema/user_private_signing.v1.schema.json",
    "user_private_signing.v2.schema.json": "nmr_api/security/user_private_signing_schema/user_private_signing.v2.schema.json",
}


def archive_members(archive: tarfile.TarFile) -> list[tarfile.TarInfo]:
    members = archive.getmembers()
    paths = set()
    for member in members:
        path = PurePosixPath(member.name)
        if path.is_absolute() or ".." in path.parts or not path.parts:
            raise ValueError(f"API source archive contains an unsafe member path: {member.name!r}.")
        if not (member.isfile() or member.isdir()) or path in paths:
            raise ValueError(f"API source archive member must be a unique file or directory: {member.name!r}.")
        paths.add(path)
    return members


def require_empty_destination(destination: Path) -> None:
    if not destination.is_dir() or destination.is_symlink() or any(destination.iterdir()):
        raise ValueError("API source extraction requires an existing, empty directory.")


@contextmanager
def verified_archive(fixture: Path, contracts: Path):
    receipt = json.loads((fixture / "receipt.json").read_text())
    if (
        not isinstance(receipt, dict)
        or set(receipt) != {"repository", "sha256"}
        or receipt["repository"] != UPSTREAM
        or not isinstance(receipt["sha256"], str)
        or re.fullmatch(r"[0-9a-f]{64}", receipt["sha256"]) is None
    ):
        raise ValueError("API fixture receipt must identify the upstream repository and SHA-256.")
    with (fixture / "source.tar.gz").open("rb") as source:
        digest = hashlib.file_digest(source, "sha256").hexdigest()
        if digest != receipt["sha256"]:
            raise ValueError("API fixture archive does not match its recorded checksum; no API files were extracted.")
        source.seek(0)
        with tarfile.open(fileobj=source, mode="r:gz") as archive:
            revision = archive.pax_headers.get("comment", "")
            if re.fullmatch(r"[0-9a-f]{40}", revision) is None:
                raise ValueError("API fixture archive must identify a full commit.")
            members = archive_members(archive)
            for local, remote in CONTRACTS.items():
                content = archive.extractfile(remote)
                if content is None or content.read() != (contracts / local).read_bytes():
                    raise ValueError(f"API fixture contract {local!r} differs from the GUI snapshot.")
            yield revision, archive, members


def extract(fixture: Path, contracts: Path, destination: Path) -> str:
    require_empty_destination(destination)
    with verified_archive(fixture, contracts) as (revision, archive, members):
        archive.extractall(destination, members=members, filter="data")
        return revision


def capture_candidate(repository: Path, revision: str, destination: Path) -> str:
    require_empty_destination(destination)
    commit = subprocess.check_output(
        ["git", "-C", str(repository), "rev-parse", "--verify", "--end-of-options", f"{revision}^{{commit}}"],
        text=True,
    ).strip()
    with tempfile.TemporaryDirectory(prefix="api-candidate-") as temporary:
        source = Path(temporary) / "source.tar"
        subprocess.run(
            ["git", "-C", str(repository), "archive", "--format=tar", f"--output={source}", commit], check=True
        )
        with tarfile.open(source, mode="r:") as archive:
            if archive.pax_headers.get("comment") != commit:
                raise ValueError("API candidate archive does not identify the selected commit.")
            members = archive_members(archive)
            archive.extractall(destination, members=members, filter="data")
    return commit


def stage(fixture: Path, contracts: Path, repository: Path, revision: str) -> str:
    commit = subprocess.check_output(
        ["git", "-C", str(repository), "rev-parse", "--verify", "--end-of-options", f"{revision}^{{commit}}"],
        text=True,
    ).strip()
    fixture.parent.mkdir(parents=True, exist_ok=True)
    fixture.mkdir(exist_ok=False)
    with tempfile.TemporaryDirectory(prefix=".api-fixture-", dir=fixture.parent) as temporary:
        stage = Path(temporary)
        raw = stage / "source.tar"
        subprocess.run(
            ["git", "-C", str(repository), "archive", "--format=tar", f"--output={raw}", commit], check=True
        )
        with raw.open("rb") as source, (fixture / "source.tar.gz").open("wb") as target:
            with gzip.GzipFile(filename="", fileobj=target, mode="wb", mtime=0) as compressed:
                shutil.copyfileobj(source, compressed)
        with (fixture / "source.tar.gz").open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
        (fixture / "receipt.json").write_text(json.dumps({
            "repository": UPSTREAM, "sha256": digest
        }, indent=2) + "\n")
        with verified_archive(fixture, contracts):
            pass
    return commit


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixture", type=Path)
    parser.add_argument("--contracts", type=Path, default=ROOT / "api-contract")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check")
    extraction = commands.add_parser("extract")
    extraction.add_argument("destination", type=Path)
    refresh = commands.add_parser("stage")
    refresh.add_argument("--repository", type=Path, required=True)
    refresh.add_argument("--revision", required=True)
    candidate = commands.add_parser("candidate", help="Extract a committed API candidate without changing the pinned fixture or GUI contracts.")
    candidate.add_argument("--repository", type=Path, required=True)
    candidate.add_argument("--revision", required=True)
    candidate.add_argument("destination", type=Path)
    arguments = parser.parse_args()
    try:
        if arguments.command == "candidate":
            revision = capture_candidate(arguments.repository, arguments.revision, arguments.destination)
        elif arguments.command == "stage":
            if arguments.fixture is None:
                raise ValueError("API fixture staging requires an explicit new directory.")
            revision = stage(arguments.fixture, arguments.contracts, arguments.repository, arguments.revision)
        elif arguments.command == "extract":
            revision = extract(arguments.fixture or FIXTURE, arguments.contracts, arguments.destination)
        else:
            with verified_archive(arguments.fixture or FIXTURE, arguments.contracts) as (revision, _, _):
                pass
        print(revision)
    except (ValueError, OSError, EOFError, KeyError, tarfile.TarError, subprocess.CalledProcessError) as error:
        operation = "capture the API candidate" if arguments.command == "candidate" else f"{arguments.command} the API fixture"
        parser.exit(1, f"Cannot {operation}: {error}\n")


if __name__ == "__main__":
    main()
