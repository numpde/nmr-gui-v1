"""Admit API source revisions for the disposable runtime fixture."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
DEPENDENCY = "upstream/nmr-api"


def git(repository: Path, *arguments: str) -> bytes:
    result = subprocess.run(["git", "-C", str(repository), *arguments], capture_output=True, check=False)

    if result.returncode:
        raise ValueError(f"Git could not read API source at {repository}: {result.stderr.decode(errors='replace').strip()}")

    return result.stdout


def resolve_commit(repository: Path, revision: str) -> str:
    return git(repository, "rev-parse", "--verify", "--end-of-options", f"{revision}^{{commit}}").decode().strip()


def clean_checkout(repository: Path, commit: str) -> None:
    if not repository.is_dir() or repository.is_symlink() or not (repository / ".git").exists():
        raise ValueError(f"API checkout is unavailable at {repository}; run git submodule update --init -- upstream/nmr-api.")

    if Path(git(repository, "rev-parse", "--show-toplevel").decode().strip()).resolve() != repository.resolve():
        raise ValueError(f"API source path {repository} must be its own Git checkout.")

    actual = resolve_commit(repository, "HEAD")

    if actual != commit:
        raise ValueError(
            f"API checkout is at {actual}, but the selected commit is {commit}; "
            f"check out the selected commit before continuing."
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

    (metadata, path) = entries[0].split(b"\t", 1)
    (mode, commit, stage) = metadata.split()

    if (mode != b"160000") or (stage != b"0") or (path != DEPENDENCY.encode()):
        raise ValueError(
            "API dependency upstream/nmr-api is not a stage-zero gitlink; "
            "resolve conflicts and stage the intended submodule commit."
        )

    return commit.decode()


def select(root: Path = ROOT) -> str:
    commit = staged_pin(root)
    repository = root / DEPENDENCY

    clean_checkout(repository, commit)

    return commit


def update(gui_root: Path, source_repository: Path, candidate_revision: str) -> None:
    api_commit = resolve_commit(source_repository, candidate_revision)

    if candidate_revision != api_commit:
        raise ValueError(f"API preparation requires the full commit identity: {candidate_revision=} resolves to {api_commit=}.")

    clean_checkout(source_repository, api_commit)

    if git(gui_root, "status", "--porcelain", "--untracked-files=all"):
        raise ValueError(f"Cannot prepare an API update because {gui_root=} has uncommitted GUI changes.")

    previous_pin = select(gui_root)

    if previous_pin == api_commit:
        print(f"GUI already pins API {api_commit}.")

        return

    # Child Make commands use their own defaults and the already admitted engine.
    command_environment = dict(os.environ)

    for inherited_override in (
        "MAKEFLAGS",
        "MFLAGS",
        "MAKEOVERRIDES",
        "GNUMAKEFLAGS",
        "MAKEFILES",
        "API_CONTRACT_ROOT",
    ):
        command_environment.pop(inherited_override, None)

    def run_make(make_target: str) -> None:
        subprocess.run(["make", "--no-print-directory", make_target], cwd=gui_root, env=command_environment, check=True)

    run_make("guard-api-contract-unmounted")
    api_dependency = gui_root / DEPENDENCY

    git(
        api_dependency,
        "fetch",
        "--no-tags",
        "--no-recurse-submodules",
        "--",
        str(source_repository.resolve()),
        api_commit,
    )

    try:
        git(api_dependency, "checkout", "--detach", api_commit)
        run_make("_api-contract/generate")
        clean_checkout(api_dependency, api_commit)
    except (ValueError, OSError, subprocess.CalledProcessError):
        print(
            f"API preparation did not finish. The API checkout and generated sources may retain changes in {gui_root=}.",
            file=sys.stderr,
        )

        raise

    print(
        f"Prepared API {api_commit}. Review and commit the GUI dependency and generated sources, then qualify before deployment."
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)

    parser.add_argument("--root", type=Path, default=ROOT)
    commands = parser.add_subparsers(dest="command", required=True)

    commands.add_parser("select")
    candidate = commands.add_parser("candidate")

    candidate.add_argument("--repository", type=Path, required=True)
    candidate.add_argument("--revision", required=True)
    update_parser = commands.add_parser("update")

    update_parser.add_argument("--repository", type=Path, required=True)
    update_parser.add_argument("--revision", required=True)
    arguments = parser.parse_args()

    try:
        if arguments.command == "update":
            update(arguments.root, arguments.repository, arguments.revision)

            return

        if arguments.command == "candidate":
            commit = resolve_commit(arguments.repository, arguments.revision)

            clean_checkout(arguments.repository, commit)
        elif arguments.command == "select":
            commit = select(arguments.root)

        print(commit)
    except subprocess.CalledProcessError as make_error:
        parser.exit(make_error.returncode, f"Cannot {arguments.command} API source because {make_error=}.\n")
    except (ValueError, OSError) as error:
        parser.exit(1, f"Cannot {arguments.command} API source: {error}\n")


if __name__ == "__main__":
    main()
