"""Admit API source revisions for the disposable runtime fixture."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
DEPENDENCY = "upstream/nmr-api"
LOCAL_SOURCE_PROTOCOL = ("-c", "protocol.allow=never", "-c", "protocol.file.allow=always")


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

    api_dependency = gui_root / DEPENDENCY

    if api_dependency.parent.is_symlink() or api_dependency.is_symlink():
        raise ValueError(f"API dependency path must not be symlinked: {api_dependency}.")

    initialize_dependency = not (api_dependency / ".git").exists()
    gui_changes = git(gui_root, "status", "--porcelain", "--untracked-files=all", "-z").split(b"\0")

    if initialize_dependency and not api_dependency.exists():
        # Only the absent checkout is allowed; staged gitlink edits remain dirt.
        gui_changes = [entry for entry in gui_changes if entry != (b" D " + DEPENDENCY.encode())]

    if any(gui_changes):
        raise ValueError(f"Cannot prepare an API update because {gui_root=} has uncommitted GUI changes.")

    previous_pin = staged_pin(gui_root)

    if initialize_dependency:
        if api_dependency.exists() and (not api_dependency.is_dir() or any(api_dependency.iterdir())):
            raise ValueError(f"API initialization requires a missing or empty directory: {api_dependency}. Existing files were preserved.")
    else:
        clean_checkout(api_dependency, previous_pin)

    if (not initialize_dependency) and (previous_pin == api_commit):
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

    try:
        if initialize_dependency:
            print(
                f"Initializing the missing GUI API copy from {source_repository.resolve()} at {api_commit}. "
                f"Source transfer stays local. Configured Git remotes will be preserved.",
                flush=True,
            )

            git(gui_root, "submodule", "init", "--", DEPENDENCY)
            module_url = git(gui_root, "config", "--get", f"submodule.{DEPENDENCY}.url").decode().strip()
            cached_git = gui_root / git(gui_root, "rev-parse", "--git-path", f"modules/{DEPENDENCY}").decode().strip()

            if cached_git.exists():
                if git(gui_root, f"--git-dir={cached_git}", "diff", "--cached", "--name-only", "HEAD", "--"):
                    raise ValueError(f"Cached API source has staged changes at {cached_git}. Existing work was preserved.")

                git(
                    gui_root,
                    *LOCAL_SOURCE_PROTOCOL,
                    "submodule",
                    "update",
                    "--init",
                    "--no-fetch",
                    "--",
                    DEPENDENCY,
                )
            else:
                # Rewrite this transfer only, preserving the registered remotes.
                git(
                    gui_root,
                    *LOCAL_SOURCE_PROTOCOL,
                    "-c",
                    f"url.{source_repository.resolve().as_uri()}.insteadOf={module_url}",
                    "clone",
                    "--no-hardlinks",
                    "--no-checkout",
                    "--no-recurse-submodules",
                    "--",
                    module_url,
                    DEPENDENCY,
                )

                git(gui_root, "submodule", "absorbgitdirs", "--", DEPENDENCY)

        git(
            api_dependency,
            *LOCAL_SOURCE_PROTOCOL,
            "fetch",
            "--no-tags",
            "--no-recurse-submodules",
            "--",
            str(source_repository.resolve()),
            api_commit,
        )

        git(api_dependency, "checkout", "--detach", api_commit)
        try:
            run_make("_api-contract/generate")
        except subprocess.CalledProcessError:
            print(
                f"Contract generation failed for API {api_commit}. Retained checkout: {api_dependency}.\n"
                "Confirm this checkout is clean and still at that revision. After correcting the reported cause, "
                "run make api-contract/generate with the same DOCKER_CONTEXT, then make api-contract/check-generated. "
                "Review and commit the intended API pin and generated sources before qualification.",
                file=sys.stderr,
            )
            raise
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
