#!/usr/bin/env python3
"""Coordinate one Compose runtime's foreground life and serialized teardown."""

from __future__ import annotations

import fcntl
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
import time
from typing import TextIO

from local_state import OWNER_CONFLICT_RECOVERY, PERMISSION_CONFLICT_RECOVERY, directory_lease, owned_directory


CONTAINER_ID_RE = re.compile(r"[0-9a-f]{64}\Z")
CONTAINER_STATE_RE = re.compile(r"(true|false) ([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])\Z")
ENDPOINT_ID_RE = re.compile(r"[0-9a-f]{64}\Z")
STOP_REQUEST_BYTES = 65  # One ASCII endpoint hash and a newline.
PUBLISHED_REQUEST_PATH_ENV = "NMR_GUI_PUBLISHED_STOP_REQUEST"
PUBLISHED_REQUEST_DEVICE_ENV = "NMR_GUI_PUBLISHED_STOP_REQUEST_DEVICE"
PUBLISHED_REQUEST_INODE_ENV = "NMR_GUI_PUBLISHED_STOP_REQUEST_INODE"

type InodeIdentity = tuple[int, int]


def state_directory(directory: Path, *, create: bool = True) -> Path:
    root = Path(os.environ.get("NMR_GUI_LOCAL_STATE_ROOT", str(Path(__file__).resolve().parents[2] / "tmp")))

    return owned_directory(directory, create_missing=create, owned_root=root)


class SupervisionError(Exception):
    """The requested runtime lifecycle operation cannot complete truthfully."""


class SupervisionSignal(Exception):
    """The foreground supervisor received an operator termination signal."""

    def __init__(self, status: int) -> None:
        self.status = status


def main(argv: list[str]) -> int:
    if (len(argv) == 2) and (argv[0] == "--require-no-live-stop"):
        return require_no_live_stop_main(Path(argv[1]))

    if argv and (argv[0] == "--complete-teardown"):
        return complete_teardown_main(argv[1:])

    if argv and (argv[0] == "--request-stop"):
        return request_stop_main(argv[1:])

    if argv and (argv[0] == "--accept-published"):
        return accept_published_main(argv[1:])

    try:
        (service, stop_request_dir, down_target, compose) = parse_arguments(argv)
        admitted_endpoint = endpoint_id()
    except SupervisionError as error:
        print(error, file=sys.stderr)

        return 2

    previous_int = signal.signal(signal.SIGINT, raise_supervision_signal)
    previous_term = signal.signal(signal.SIGTERM, raise_supervision_signal)

    try:
        try:
            status = supervise(service, stop_request_dir, admitted_endpoint, compose)
        except SupervisionSignal as error:
            status = error.status
        except SupervisionError as error:
            print(error, file=sys.stderr)
            status = 2
        except KeyboardInterrupt:
            status = 130
    finally:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)

    try:
        try:
            command = ["make", "--no-print-directory", down_target]
            cleanup_status = complete_teardown(stop_request_dir, admitted_endpoint, command)
        except SupervisionError as error:
            print(error, file=sys.stderr)
            cleanup_status = 2
    finally:
        signal.signal(signal.SIGINT, previous_int)
        signal.signal(signal.SIGTERM, previous_term)

    return cleanup_status if (status == 0) and (cleanup_status != 0) else status


def require_no_live_stop_main(directory: Path) -> int:
    try:
        require_absolute_directory(directory)
        require_no_live_stop(directory, endpoint_id())

        return 0
    except SupervisionError as error:
        print(error, file=sys.stderr)

        return 2


def complete_teardown_main(argv: list[str]) -> int:
    if (len(argv) < 3) or (argv[1] != "--"):
        print(
            "Compose teardown completion requires a directory and command after '--'.",
            file=sys.stderr,
        )

        return 2

    try:
        directory = Path(argv[0])

        require_absolute_directory(directory)

        return complete_teardown(directory, endpoint_id(), argv[2:])
    except SupervisionError as error:
        print(error, file=sys.stderr)

        return 2


def request_stop_main(argv: list[str]) -> int:
    try:
        (directory, command) = parse_request_stop_arguments(argv)
    except SupervisionError as error:
        print(error, file=sys.stderr)

        return 2

    previous_int = signal.signal(signal.SIGINT, raise_supervision_signal)
    previous_term = signal.signal(signal.SIGTERM, raise_supervision_signal)

    try:
        try:
            return publish_stop_request(directory, endpoint_id(), command)
        except SupervisionSignal as error:
            return error.status
        except SupervisionError as error:
            print(error, file=sys.stderr)

            return 2
        except KeyboardInterrupt:
            return 130
    finally:
        signal.signal(signal.SIGINT, previous_int)
        signal.signal(signal.SIGTERM, previous_term)


def accept_published_main(argv: list[str]) -> int:
    if (len(argv) < 2) or (argv[0] != "--"):
        print(
            "Accepted Compose stop teardown requires a command after '--'.",
            file=sys.stderr,
        )

        return 2

    try:
        request_path = Path(os.environ[PUBLISHED_REQUEST_PATH_ENV])

        expected = (
            int(os.environ[PUBLISHED_REQUEST_DEVICE_ENV]),
            int(os.environ[PUBLISHED_REQUEST_INODE_ENV]),
        )

        admitted_endpoint = endpoint_id()

        ensure_published_request_accepted(request_path, expected, admitted_endpoint)

        return complete_teardown(request_path.parent, admitted_endpoint, argv[1:])
    except (KeyError, ValueError):
        print("Published Compose stop request identity is unavailable.", file=sys.stderr)

        return 2
    except SupervisionError as error:
        print(error, file=sys.stderr)

        return 2


def parse_request_stop_arguments(argv: list[str]) -> tuple[Path, list[str]]:
    if (len(argv) < 3) or (argv[1] != "--"):
        raise SupervisionError("Compose stop publication requires a directory and command after '--'.")

    directory = Path(argv[0])

    require_absolute_directory(directory)

    return (directory, argv[2:])


def publish_stop_request(directory: Path, admitted_endpoint: str, command: list[str]) -> int:
    try:
        state_directory(directory)

        # The directory gate closes the create-before-flock race with recovery.
        # The file lease then protects initialization and the whole active stop.
        with directory_lease(directory):
            reclaim_staged_requests(directory)
            (descriptor, temporary_name) = tempfile.mkstemp(prefix=".request-", dir=directory)
            request_file = os.fdopen(descriptor, "r+", encoding="ascii")

            fcntl.flock(request_file, fcntl.LOCK_EX)
    except (OSError, ValueError) as error:
        raise SupervisionError("Compose stop request could not be created safely.") from error

    temporary = Path(temporary_name)
    published = directory / temporary.name.removeprefix(".")
    request_identity = inode_identity(os.fstat(request_file.fileno()))
    status: int | None = None

    try:
        try:
            request_file.write(f"{admitted_endpoint}\n")
            request_file.flush()
            os.link(temporary, published, follow_symlinks=False)
            temporary.unlink()
        except OSError as error:
            raise SupervisionError("Compose stop request could not be published safely.") from error

        status = signal_status(
            run(
                command,
                capture=False,
                environment={
                    PUBLISHED_REQUEST_PATH_ENV: str(published),
                    PUBLISHED_REQUEST_DEVICE_ENV: str(request_identity[0]),
                    PUBLISHED_REQUEST_INODE_ENV: str(request_identity[1]),
                },
            ).returncode
        )

        return status
    finally:
        try:
            try:
                if (status != 0) and incomplete_teardown_exists(directory, admitted_endpoint):
                    print(
                        "Runtime stop was accepted; exact teardown remains incomplete.",
                        file=sys.stderr,
                    )
            except SupervisionError as error:
                print(error, file=sys.stderr)

            cleanup_error = None

            for request_path in (temporary, published):
                try:
                    unlink_same_inode(request_path, request_identity)
                except SupervisionError as error:
                    cleanup_error = error

                    print(
                        f'Compose stop cleanup failed at {request_path}: {error}. Retry the same stop command.',
                        file=sys.stderr,
                    )

            if (cleanup_error is not None) and (status == 0):
                raise cleanup_error
        finally:
            request_file.close()


def parse_arguments(argv: list[str]) -> tuple[str, Path, str, list[str]]:
    if (len(argv) < 7) or (argv[0] != "--service") or (argv[2] != "--stop-request-dir") or (argv[4] != "--down-target"):
        raise SupervisionError("Compose supervision requires --service, --stop-request-dir, and --down-target.")

    try:
        separator = argv.index("--", 6)
    except ValueError as error:
        raise SupervisionError("Compose supervision command must follow '--'.") from error

    if (separator != 6) or ((separator + 1) == len(argv)):
        raise SupervisionError("Compose supervision command must follow '--'.")

    stop_request_dir = Path(argv[3])

    require_absolute_directory(stop_request_dir)

    return (argv[1], stop_request_dir, argv[5], argv[separator + 1 :])


def supervise(
    service: str,
    stop_request_dir: Path,
    admitted_endpoint: str,
    compose: list[str],
) -> int:
    selected = run([*compose, "ps", "--all", "--quiet", service])

    if selected.returncode != 0:
        raise SupervisionError("Started Compose service container lookup failed.")

    container_id = selected.stdout.strip()

    if not CONTAINER_ID_RE.fullmatch(container_id):
        raise SupervisionError("Started Compose service did not resolve to exactly one Docker container.")

    logs = start_logs(container_id)
    stop_accepted = False

    try:
        while True:
            if (not stop_accepted) and accept_stop_requested(stop_request_dir, admitted_endpoint):
                stopped = run(["docker", "stop", container_id], inherit_descriptors=True)

                if stopped.returncode != 0:
                    raise SupervisionError("Supervised Docker container stop request failed.")

                stop_accepted = True

            if logs.poll() is not None:
                break

            time.sleep(0.05)

        logs_status = logs.returncode
    finally:
        if logs.poll() is None:
            logs.terminate()

            try:
                logs.wait(timeout=3)
            except subprocess.TimeoutExpired:
                logs.kill()
                logs.wait(timeout=3)

    inspected = run(
        [
            "docker",
            "inspect",
            "--format",
            "{{.State.Running}} {{.State.ExitCode}}",
            container_id,
        ]
    )

    if inspected.returncode != 0:
        raise SupervisionError("Supervised Docker container state inspection failed.")

    match = CONTAINER_STATE_RE.fullmatch(inspected.stdout.strip())

    if match is None:
        raise SupervisionError("Supervised Docker container returned malformed state.")

    (running, exit_code_text) = match.groups()

    if stop_accepted:
        return 0

    if running == "false":
        return int(exit_code_text)

    if logs_status != 0:
        raise SupervisionError("Docker log following failed while the service was still running.")

    raise SupervisionError("Docker log following ended while the service was still running.")


def stop_requested(directory: Path, admitted_endpoint: str) -> bool:
    if incomplete_teardown_exists(directory, admitted_endpoint):
        return True

    return live_stop_requested(directory, admitted_endpoint)


def accept_stop_requested(directory: Path, admitted_endpoint: str) -> bool:
    if incomplete_teardown_exists(directory, admitted_endpoint):
        return True

    if not live_stop_requested(directory, admitted_endpoint):
        return False

    mark_teardown_incomplete(directory, admitted_endpoint)

    return True


def live_stop_requested(directory: Path, admitted_endpoint: str) -> bool:
    try:
        with directory_lease(directory):
            reclaim_staged_requests(directory)
            request_paths = list(directory.glob("request-*"))
    except FileNotFoundError:
        return False
    except OSError as error:
        raise SupervisionError("Compose stop-request directory could not be read.") from error

    for path in request_paths:
        requested_endpoint = inspect_live_request(path)

        if requested_endpoint != admitted_endpoint:
            continue

        return True

    return False


def reclaim_staged_requests(directory: Path) -> None:
    """Reclaim unpublished records only after their publisher releases its lease."""

    for path in directory.glob('.request-*'):
        opened = open_request(path)

        if opened is None:
            continue

        (request_file, request_identity) = opened

        try:
            if try_lock_request(request_file):
                unlink_same_inode(path, request_identity)
        finally:
            request_file.close()


def inspect_live_request(path: Path) -> str | None:
    opened = open_request(path)

    if opened is None:
        return None

    (request_file, request_identity) = opened

    try:
        if not try_lock_request(request_file):
            return read_stop_request(request_file, request_path=path)

        unlink_same_inode(path, request_identity)

        return None
    finally:
        request_file.close()


def try_lock_request(request_file: TextIO) -> bool:
    try:
        fcntl.flock(request_file, fcntl.LOCK_EX | fcntl.LOCK_NB)

        return True
    except BlockingIOError:
        return False
    except OSError as error:
        raise SupervisionError("Compose stop request lease could not be inspected.") from error


def ensure_published_request_accepted(request_path: Path, expected: InodeIdentity, admitted_endpoint: str) -> None:
    if (
        not request_path.is_absolute() or
        not request_path.name.startswith("request-") or
        (request_path.name == "request-")
    ):
        raise SupervisionError("Published Compose stop request path is malformed.")

    if incomplete_teardown_exists(request_path.parent, admitted_endpoint):
        return

    opened = open_request(request_path)

    if opened is None:
        raise SupervisionError("Published Compose stop request disappeared before teardown admission.")

    (request_file, observed) = opened

    try:
        if observed != expected:
            raise SupervisionError("Published Compose stop request identity changed.")

        if read_stop_request(request_file, request_path=request_path) != admitted_endpoint:
            raise SupervisionError("Published Compose stop request names another Docker endpoint.")

        if try_lock_request(request_file):
            raise SupervisionError("Compose stop request was cancelled before teardown admission.")

        mark_teardown_incomplete(request_path.parent, admitted_endpoint)
    finally:
        request_file.close()


def read_stop_request(request_file: TextIO, *, request_path: Path) -> str:
    try:
        request_file.seek(0)
        contents = request_file.read(STOP_REQUEST_BYTES + 1)
        fields = contents.split()
    except (OSError, UnicodeError) as error:
        raise SupervisionError(
            f"Compose stop request could not be read safely: {request_path}. {OWNER_CONFLICT_RECOVERY}"
        ) from error

    if not (
        (len(contents) <= STOP_REQUEST_BYTES) and
        (len(fields) == 1) and
        (ENDPOINT_ID_RE.fullmatch(fields[0]) is not None)
    ):
        raise SupervisionError(f"Compose stop request is malformed: {request_path}. {OWNER_CONFLICT_RECOVERY}")

    return fields[0]


def open_request(path: Path) -> tuple[TextIO, InodeIdentity] | None:
    opened = open_regular(path, writable=True, label="Compose stop request")

    if opened is None:
        return None

    (descriptor, request_identity) = opened

    return (os.fdopen(descriptor, "r+", encoding="ascii"), request_identity)


def incomplete_teardown_path(directory: Path, admitted_endpoint: str) -> Path:
    return directory / f"incomplete-{admitted_endpoint}"


def incomplete_teardown_exists(directory: Path, admitted_endpoint: str) -> bool:
    opened = open_incomplete_teardown(directory, admitted_endpoint)

    if opened is None:
        return False

    (descriptor, _identity) = opened

    os.close(descriptor)

    return True


def mark_teardown_incomplete(directory: Path, admitted_endpoint: str) -> None:
    try:
        state_directory(directory)
    except (OSError, ValueError) as error:
        raise SupervisionError("Compose stop-request directory could not be created safely.") from error

    marker = incomplete_teardown_path(directory, admitted_endpoint)
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_CLOEXEC

    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW

    try:
        descriptor = os.open(marker, flags, 0o600)
    except FileExistsError:
        incomplete_teardown_exists(directory, admitted_endpoint)

        return
    except OSError as error:
        raise SupervisionError("Incomplete Compose teardown marker could not be created safely.") from error

    os.close(descriptor)


def complete_teardown(directory: Path, admitted_endpoint: str, command: list[str]) -> int:
    mark_teardown_incomplete(directory, admitted_endpoint)
    status = signal_status(run(command, capture=False, inherit_descriptors=True).returncode)

    if status == 0:
        clear_incomplete_teardown(directory, admitted_endpoint)

    return status


def clear_incomplete_teardown(directory: Path, admitted_endpoint: str) -> None:
    marker = incomplete_teardown_path(directory, admitted_endpoint)
    opened = open_incomplete_teardown(directory, admitted_endpoint)

    if opened is None:
        return

    (descriptor, marker_identity) = opened

    try:
        unlink_same_inode(marker, marker_identity)
    finally:
        os.close(descriptor)


def open_incomplete_teardown(directory: Path, admitted_endpoint: str) -> tuple[int, InodeIdentity] | None:
    opened = open_regular(
        incomplete_teardown_path(directory, admitted_endpoint),
        writable=False,
        label="Incomplete Compose teardown marker",
    )

    if opened is None:
        return None

    (descriptor, marker_identity) = opened

    if os.fstat(descriptor).st_size != 0:
        os.close(descriptor)
        marker = incomplete_teardown_path(directory, admitted_endpoint)

        raise SupervisionError(f"Incomplete Compose teardown marker is malformed: {marker}. {OWNER_CONFLICT_RECOVERY}")

    return (descriptor, marker_identity)


def open_regular(path: Path, *, writable: bool, label: str) -> tuple[int, InodeIdentity] | None:
    flags = (os.O_RDWR if writable else os.O_RDONLY) | os.O_CLOEXEC | os.O_NONBLOCK

    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW

    try:
        descriptor = os.open(path, flags)
    except FileNotFoundError:
        return None
    except OSError as error:
        raise SupervisionError(f"{label} could not be opened safely: {path}. {OWNER_CONFLICT_RECOVERY}") from error

    value = os.fstat(descriptor)

    if not (stat.S_ISREG(value.st_mode) and (value.st_uid == os.getuid()) and (not value.st_mode & 0o077)):
        os.close(descriptor)
        conflict_guidance = PERMISSION_CONFLICT_RECOVERY if stat.S_ISREG(value.st_mode) else OWNER_CONFLICT_RECOVERY

        raise SupervisionError(f"{label} is not a private operator-owned regular file: {path}. {conflict_guidance}")

    return (descriptor, inode_identity(value))


def unlink_same_inode(path: Path, expected: InodeIdentity) -> None:
    try:
        observed = path.stat(follow_symlinks=False)

        if inode_identity(observed) != expected:
            raise SupervisionError("Compose stop state changed during cleanup.")

        path.unlink()
    except FileNotFoundError:
        return
    except OSError as error:
        raise SupervisionError("Compose stop state changed during cleanup.") from error


def inode_identity(value: os.stat_result) -> InodeIdentity:
    return (value.st_dev, value.st_ino)


def require_no_live_stop(directory: Path, admitted_endpoint: str) -> None:
    if stop_requested(directory, admitted_endpoint):
        raise SupervisionError("An active stop or incomplete teardown prevents starting this runtime.")


def require_absolute_directory(directory: Path) -> None:
    if not directory.is_absolute():
        raise SupervisionError("Compose stop-request directory must be absolute.")

    try:
        state_directory(directory, create=False)
    except (OSError, ValueError) as error:
        raise SupervisionError(str(error)) from error


def endpoint_id() -> str:
    value = os.environ.get("NMR_GUI_DOCKER_ENDPOINT_ID", "")

    if ENDPOINT_ID_RE.fullmatch(value) is None:
        raise SupervisionError("Admitted Docker endpoint identity is unavailable.")

    return value


def signal_status(returncode: int) -> int:
    return 128 - returncode if returncode < 0 else returncode


def raise_supervision_signal(signum: int, _frame: object) -> None:
    raise SupervisionSignal(128 + signum)


def start_logs(container_id: str) -> subprocess.Popen[str]:
    try:
        return subprocess.Popen(["docker", "logs", "--follow", container_id], text=True)
    except OSError as error:
        raise SupervisionError("Compose supervision could not start 'docker'.") from error


def run(
    arguments: list[str],
    *,
    capture: bool = True,
    environment: dict[str, str] | None = None,
    inherit_descriptors: bool = False,
) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(
            arguments,
            text=True,
            stdout=subprocess.PIPE if capture else None,
            env=None if environment is None else {**os.environ, **environment},
            close_fds=not inherit_descriptors,
            check=False,
        )
    except OSError as error:
        raise SupervisionError(f"Compose supervision could not start '{arguments[0]}'.") from error


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
