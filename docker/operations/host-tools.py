#!/usr/bin/env python3
"""Prepare one verified interpreter cache and lease it for each consumer."""

import fcntl
import hashlib
from pathlib import Path
import shutil
import signal
import sys

from local_state import (
    OWNER_CONFLICT_RECOVERY,
    OperationCancelledError,
    cancel_operation,
    exchange_directories,
    file_lease,
    invoke,
    owned_directory,
    publish_new_directory,
    recognized_owner,
)


ROOT = Path(__file__).resolve().parents[2]
PIP_URL = "https://bootstrap.pypa.io/pip/zipapp/pip-26.3.pyz"
PIP_SHA256 = "be510f6d23d345eeabdd3eec2599a3ca2df3cbc98c4afbe2631561ca12e744d7"
OWNER = "nmr-gui-host-tools-v1\n"


def owned_cache(path: Path, *, transient: bool = False) -> bool:
    if not path.exists() and not path.is_symlink():
        return False

    owned_directory(path)

    if not recognized_owner(path, owner_text=OWNER, transient=transient):
        raise ValueError(f"Host-tool state has no recognized owner and was preserved: {path}. {OWNER_CONFLICT_RECOVERY}")

    return True


def remove_cache(path: Path) -> None:
    if owned_cache(path, transient=True):
        shutil.rmtree(path)


def recover(state: Path) -> None:
    remove_cache(state / ".host-tools-stage")


def fingerprint() -> str:
    lock = (ROOT / "docker/operations/requirements.host.lock").read_bytes()

    return hashlib.sha256(lock + PIP_SHA256.encode() + sys.version.encode()).hexdigest() + "\n"


def ready(cache: Path, lease: int) -> bool:
    if not owned_cache(cache):
        return False

    marker = cache / ".ready"

    if marker.is_symlink() or not marker.is_file() or (marker.read_text() != fingerprint()):
        return False

    return (
        invoke(
            [
                str(cache / "bin/python"),
                "-I",
                "-c",
                'import linux_idmap; from importlib.metadata import version; assert version("linux-idmap") == "0.3.7"',
            ],
            lease,
            quiet=True,
        )
        == 0
    )


def prepare(state: Path, lease: int) -> int:
    cache = state / "host-tools"

    if ready(cache, lease):
        return 0

    stage = state / ".host-tools-stage"

    stage.mkdir(mode=0o700)
    (stage / ".owner").write_text(OWNER)
    primary_status = 0

    try:
        pip = stage / "pip.pyz"

        status = invoke(
            [
                "curl",
                "--fail",
                "--location",
                "--proto",
                "=https",
                "--proto-redir",
                "=https",
                "--silent",
                "--show-error",
                "--max-time",
                "60",
                "--max-filesize",
                "16777216",
                PIP_URL,
                "-o",
                str(pip),
            ],
            lease,
        )

        if status:
            primary_status = status

            return status

        if not (hashlib.sha256(pip.read_bytes()).hexdigest() == PIP_SHA256):
            raise ValueError("Host-tool bootstrap download does not match the pinned SHA-256")

        status = invoke([sys.executable, "-m", "venv", "--without-pip", str(stage)], lease)

        if status:
            primary_status = status

            return status

        status = invoke(
            [
                sys.executable,
                str(pip),
                "--python",
                str(stage / "bin/python"),
                "install",
                "--no-deps",
                "--no-cache-dir",
                "--require-hashes",
                "--only-binary=:all:",
                "-r",
                str(ROOT / "docker/operations/requirements.host.lock"),
            ],
            lease,
        )

        if status:
            primary_status = status

            return status

        pip.unlink()
        (stage / ".ready").write_text(fingerprint())

        if not ready(stage, lease):
            raise ValueError("Prepared host tools failed validation")

        if owned_cache(cache):
            exchange_directories(staged_directory=stage, published_directory=cache)
        else:
            publish_new_directory(staged_directory=stage, published_directory=cache)

        return 0
    finally:
        exception = sys.exc_info()[1]
        primary_exception = (exception is not None)

        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)

        try:
            if getattr(exception, 'retired', True):
                remove_cache(stage)
            else:
                print(f'Host-tool inputs retained until the local command retires: {stage}.', file=sys.stderr)
        except (OSError, ValueError) as error:
            print(f"Host-tool cleanup failed, retained state at {stage}: {error}.", file=sys.stderr)

            if (not primary_status) and (not primary_exception):
                raise


def main(arguments: list[str]) -> int:
    if not (arguments and (arguments[0] in ("prepare", "check", "run"))):
        raise ValueError("Use host-tools.py prepare, check or run <Python arguments>")

    operation = arguments[0]

    if not ((operation == "run") or (len(arguments) == 1)):
        raise ValueError("Only run accepts Python arguments")

    if not ((operation != "run") or (len(arguments) > 1)):
        raise ValueError("Host-tool run requires Python arguments")

    state = owned_directory(ROOT / "tmp", create_missing=(operation == 'prepare'))
    lock_path = state / '.host-tools.lock'

    if (operation != 'prepare') and not lock_path.exists() and not lock_path.is_symlink():
        raise ValueError("Run make host-tools/prepare before writing host outputs")

    with file_lease(lock_path, exclusive=(operation == "prepare"), create_missing=(operation == 'prepare')) as lease:
        recovery_needed = any(
            ((state / name).exists() or (state / name).is_symlink())
            for name in (".host-tools-stage",)
        )

        if (operation == "prepare") or recovery_needed:
            if operation != "prepare":
                fcntl.flock(lease, fcntl.LOCK_UN)
                fcntl.flock(lease, fcntl.LOCK_EX)

            recover(state)

            if operation != "prepare":
                fcntl.flock(lease, fcntl.LOCK_SH)

        if operation == "prepare":
            return prepare(state, lease)

        cache = state / "host-tools"

        if not ready(cache, lease):
            raise ValueError("Run make host-tools/prepare before writing host outputs")

        if operation == "check":
            return 0

        return invoke([str(cache / "bin/python"), *arguments[1:]], lease)


if __name__ == "__main__":
    signal.signal(signal.SIGINT, cancel_operation)
    signal.signal(signal.SIGTERM, cancel_operation)

    try:
        status = main(sys.argv[1:])
    except OperationCancelledError as error:
        status = error.status
    except (OSError, ValueError) as error:
        print(f"Host tools failed: {error}.", file=sys.stderr)
        status = getattr(error, 'status', 2)

    sys.exit(status)
