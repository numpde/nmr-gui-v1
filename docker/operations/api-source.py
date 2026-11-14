"""Admit API source revisions for the disposable runtime fixture."""
from __future__ import annotations

import argparse
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
DEPENDENCY = "upstream/nmr-api"


def git(repository: Path, *arguments: str) -> bytes:
    result = subprocess.run(
        ["git", "-C", str(repository), *arguments], capture_output=True, check=False
    )
    if result.returncode:
        raise ValueError(
            f"Git could not read API source at {repository}: "
            f"{result.stderr.decode(errors='replace').strip()}"
        )
    return result.stdout


def resolve_commit(repository: Path, revision: str) -> str:
    return git(repository, "rev-parse", "--verify", "--end-of-options", f"{revision}^{{commit}}").decode().strip()


def clean_checkout(repository: Path, commit: str) -> None:
    if not repository.is_dir() or repository.is_symlink() or not (repository / ".git").exists():
        raise ValueError(
            f"API checkout is unavailable at {repository}; run "
            "git submodule update --init -- upstream/nmr-api."
        )
    if Path(git(repository, "rev-parse", "--show-toplevel").decode().strip()).resolve() != repository.resolve():
        raise ValueError(f"API source path {repository} must be its own Git checkout.")
    actual = resolve_commit(repository, "HEAD")
    if actual != commit:
        raise ValueError(
            f"API checkout is at {actual}, but the selected commit is {commit}; "
            "check out the selected commit before continuing."
        )
    if git(repository, "status", "--porcelain", "--untracked-files=all"):
        raise ValueError(f"API checkout {repository} has source changes; commit or remove them before continuing.")


def staged_pin(root: Path) -> str:
    entries = git(root, "ls-files", "--stage", "-z", "--", DEPENDENCY).split(b"\0")
    entries = [entry for entry in entries if entry]
    if len(entries) != 1:
        raise ValueError(
            "API dependency requires one stage-zero gitlink at upstream/nmr-api; "
            "resolve conflicts and stage the intended submodule commit."
        )
    metadata, path = entries[0].split(b"\t", 1)
    mode, commit, stage = metadata.split()
    if mode != b"160000" or stage != b"0" or path != DEPENDENCY.encode():
        raise ValueError(
            "API dependency upstream/nmr-api is not a stage-zero gitlink; "
            "resolve conflicts and stage the intended submodule commit."
        )
    return commit.decode()


def select(root: Path = ROOT, expected: str | None = None) -> str:
    commit = staged_pin(root)
    if expected is not None and commit != expected:
        raise ValueError(
            f"Staged API pin changed from {expected} to {commit}; "
            "rerun the contract refresh with the intended staged pin."
        )
    repository = root / DEPENDENCY
    clean_checkout(repository, commit)
    resolve_commit(repository, commit)
    return commit


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    commands = parser.add_subparsers(dest="command", required=True)
    selection = commands.add_parser("select")
    selection.add_argument("--expected")
    candidate = commands.add_parser("candidate")
    candidate.add_argument("--repository", type=Path, required=True)
    candidate.add_argument("--revision", required=True)
    arguments = parser.parse_args()
    try:
        if arguments.command == "candidate":
            commit = resolve_commit(arguments.repository, arguments.revision)
            clean_checkout(arguments.repository, commit)
        elif arguments.command == "select":
            commit = select(arguments.root, arguments.expected)
        print(commit)
    except (ValueError, OSError) as error:
        parser.exit(1, f"Cannot {arguments.command} API source: {error}\n")


if __name__ == "__main__":
    main()
