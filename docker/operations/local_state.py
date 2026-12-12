"""Admit private state, lease native consumers and publish complete directories."""

from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager, suppress
import ctypes
import fcntl
import os
from pathlib import Path
import signal
import stat
import subprocess
import sys
import time
from types import FrameType
from typing import BinaryIO, NoReturn, cast

OWNER_CONFLICT_RECOVERY = (
    'Identify the owner. Once the state is inactive, move it elsewhere and rerun the same command.'
)

PERMISSION_CONFLICT_RECOVERY = (
    'Confirm the owner and wait for active consumers to stop before correcting ownership or permissions. '
    'Then rerun the same command.'
)


def owned_directory(state_path: Path, *, create_missing: bool = True, owned_root: Path | None = None) -> Path:
    """Reject redirects and other writers beneath the explicitly owned root."""

    if not (state_path.is_absolute() and ('..' not in state_path.parts) and (state_path != Path(state_path.anchor))):
        raise ValueError(f'Local state requires an absolute path below the filesystem root: {state_path}')

    owned_root = state_path if owned_root is None else owned_root

    if not state_path.is_relative_to(owned_root):
        raise ValueError(f'Local state path is outside its owned root: {state_path}')

    ancestor_path = Path(state_path.anchor)

    for path_component in state_path.parts[1:]:
        ancestor_path /= path_component

        try:
            directory_stat = ancestor_path.lstat()
        except FileNotFoundError:
            if not create_missing:
                continue

            with suppress(FileExistsError):
                ancestor_path.mkdir(mode=0o700)

            directory_stat = ancestor_path.lstat()

        if not stat.S_ISDIR(directory_stat.st_mode):
            raise ValueError(f'Local state path must be an ordinary directory: {ancestor_path}. {OWNER_CONFLICT_RECOVERY}')

        if not (
            not ancestor_path.is_relative_to(owned_root) or
            ((directory_stat.st_uid == os.getuid()) and (not directory_stat.st_mode & 0o022))
        ):
            raise ValueError(f'Local state ancestor allows another operator to replace state: {ancestor_path}. {PERMISSION_CONFLICT_RECOVERY}')

    return state_path


def recognized_owner(directory: Path, *, owner_text: str, transient: bool = False) -> bool:
    """Recover only empty reserved scratch or its interrupted initial marker."""

    with os.scandir(directory) as entries:
        first_entry = next(entries, None)

        if first_entry is None:
            return transient

        only_marker = (first_entry.name == '.owner') and (next(entries, None) is None)

    marker = directory / '.owner'

    try:
        marker_stat = marker.lstat()
    except FileNotFoundError:
        return False

    expected = owner_text.encode()

    if not (
        stat.S_ISREG(marker_stat.st_mode) and
        (marker_stat.st_uid == os.getuid()) and
        (marker_stat.st_nlink == 1) and
        (marker_stat.st_size <= len(expected))
    ):
        return False

    with marker.open('rb') as marker_stream:
        actual = marker_stream.read(len(expected) + 1)

    if actual == expected:
        return True

    # No producer may write payload until its complete owner token is stored.
    return transient and only_marker and expected.startswith(actual)


class OperationCancelledError(Exception):
    """Carry signal status and retirement facts through the owning cleanup."""

    def __init__(self, signum: int) -> None:
        self.status = 128 + signum
        self.retired = True


class CommandExecutionError(ValueError):
    """Preserve the command result while reporting unfinished descendants."""

    def __init__(self, failure_message: str, exit_status: int) -> None:
        super().__init__(failure_message)
        self.status = exit_status
        self.retired = True


def cancel_operation(signum: int, _frame: FrameType | None) -> NoReturn:
    """Let the operation settle its consumers before returning signal status."""
    raise OperationCancelledError(signum)


def group_retired(process_group_id: int) -> bool:
    """Require every member to retire, allowing zombies whose handles are closed."""

    try:
        os.killpg(process_group_id, 0)
    except ProcessLookupError:
        return True
    except PermissionError:
        return False

    for process_entry in Path('/proc').iterdir():
        if not process_entry.name.isdecimal():
            continue

        try:
            process_fields = (process_entry / 'stat').read_text(errors='replace').rsplit(')', 1)[1].split()

            if (int(process_fields[2]) == process_group_id) and (process_fields[0] != 'Z'):
                return False
        except (FileNotFoundError, ProcessLookupError):
            continue
        except PermissionError:
            return False

    return True


def invoke(
    command_arguments: list[str],
    lease_descriptor: int,
    *,
    quiet: bool = False,
    log_stream: BinaryIO | None = None,
    command_environment: Mapping[str, str] | None = None,
    file_size_limit_bytes: int | None = None,
    receive_stdout: Callable[[BinaryIO], None] | None = None,
) -> int:
    """Hold the inherited lease until the supervised process group retires."""

    if file_size_limit_bytes is not None:
        # Set the limit after starting a fresh interpreter, avoiding preexec_fn
        # in a forked child of a potentially threaded operator process.
        command_arguments = [
            sys.executable,
            '-I',
            '-c',
            'import os, resource, sys; limit=int(sys.argv[1]); '
            'resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit)); '
            'os.execvp(sys.argv[2], sys.argv[2:])',
            str(file_size_limit_bytes),
            *command_arguments,
        ]

    command_process = subprocess.Popen(
        command_arguments,
        start_new_session=True,
        pass_fds=(lease_descriptor,),
        stdout=subprocess.PIPE if receive_stdout else (subprocess.DEVNULL if quiet else log_stream),
        stderr=log_stream
        if receive_stdout
        else (subprocess.DEVNULL if quiet else (subprocess.STDOUT if log_stream is not None else None)),
        env=command_environment,
    )

    try:
        if receive_stdout is not None:
            stdout_pipe = cast('BinaryIO', command_process.stdout)

            receive_stdout(stdout_pipe)
            stdout_pipe.close()

        exit_status = command_process.wait()
        exit_status = exit_status if exit_status >= 0 else 128 - exit_status

        if not group_retired(command_process.pid):
            raise CommandExecutionError(
                f'Local command group retirement is unconfirmed after its leader exited: {command_process.pid}',
                exit_status or 2,
            )

        return exit_status
    except BaseException as command_error:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)

        for stop_signal in (signal.SIGTERM, signal.SIGKILL):
            with suppress(ProcessLookupError):
                os.killpg(command_process.pid, stop_signal)

            with suppress(subprocess.TimeoutExpired):
                command_process.wait(timeout=5)

        retirement_deadline = time.monotonic() + 5

        while not group_retired(command_process.pid) and (time.monotonic() < retirement_deadline):
            time.sleep(0.01)

        if not group_retired(command_process.pid):
            command_error.retired = False
            recovery_root = Path(f'/proc/self/fd/{lease_descriptor}').readlink().parent
            recovery_marker = recovery_root / f'.unretired-{command_process.pid}'

            try:
                marker_descriptor = os.open(
                    recovery_marker,
                    os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                    0o600
                )

                os.close(marker_descriptor)
            except OSError as marker_error:
                print(
                    f'Cannot record unfinished command group {command_process.pid} at {recovery_marker}: {marker_error}.',
                    file=sys.stderr,
                )

            print(
                f'Local command group {command_process.pid} has not retired. Inputs must be preserved.',
                file=sys.stderr
            )

        raise


@contextmanager
def directory_lease(directory: Path) -> Iterator[None]:
    """Serialize short filesystem publication without adding a lock record."""
    descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)

    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        yield
    finally:
        os.close(descriptor)


@contextmanager
def file_lease(lock_path: Path, *, exclusive: bool = True, create_missing: bool = True) -> Iterator[int]:
    """Serialize writers and retain unresolved consumer records for later retry."""
    open_flags = os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK

    if create_missing:
        open_flags |= os.O_CREAT

    lock_descriptor = os.open(lock_path, open_flags, 0o600)

    try:
        lock_stat = os.fstat(lock_descriptor)

        if not (
            stat.S_ISREG(lock_stat.st_mode) and
            (lock_stat.st_uid == os.getuid()) and
            (not lock_stat.st_mode & 0o077) and
            (lock_stat.st_nlink == 1) and
            (lock_stat.st_size == 0)
        ):
            conflict_guidance = (
                PERMISSION_CONFLICT_RECOVERY
                if (stat.S_ISREG(lock_stat.st_mode) and (lock_stat.st_nlink == 1) and (lock_stat.st_size == 0))
                else OWNER_CONFLICT_RECOVERY
            )

            raise ValueError(f'Local state lease must be an empty private operator-owned file: {lock_path}. {conflict_guidance}')

        fcntl.flock(lock_descriptor, fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)

        for recovery_marker in lock_path.parent.glob('.unretired-*'):
            try:
                marker_stat = recovery_marker.lstat()
            except FileNotFoundError:
                # Shared admissions can retire the same settled record.
                continue

            group_text = recovery_marker.name.removeprefix('.unretired-')

            if not (
                group_text.isascii() and
                group_text.isdecimal() and
                (int(group_text) > 0) and
                stat.S_ISREG(marker_stat.st_mode) and
                (marker_stat.st_uid == os.getuid()) and
                (not marker_stat.st_mode & 0o077) and
                (marker_stat.st_nlink == 1) and
                (marker_stat.st_size == 0)
            ):
                raise ValueError(f'Unrecognized local command recovery record was preserved: {recovery_marker}. {OWNER_CONFLICT_RECOVERY}')

            if not group_retired(int(group_text)):
                raise ValueError(f'Local command group {group_text} has not retired. State preserved at {recovery_marker.parent}. Retry the same command after it stops')

            recovery_marker.unlink(missing_ok=True)

        yield lock_descriptor
    finally:
        os.close(lock_descriptor)


def rename_directory(*, staged_directory: Path, published_directory: Path, rename_flags: int) -> None:
    """Use Linux atomic publication without a weaker check-then-rename fallback."""
    libc = ctypes.CDLL(None, use_errno=True)
    native_rename = libc.renameat2
    native_rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    native_rename.restype = ctypes.c_int
    at_current_directory = -100

    if not (
        native_rename(
            at_current_directory,
            os.fsencode(staged_directory),
            at_current_directory,
            os.fsencode(published_directory),
            rename_flags,
        )
        == 0
    ):
        rename_errno = ctypes.get_errno()

        raise OSError(rename_errno, os.strerror(rename_errno), str(published_directory))


def publish_new_directory(*, staged_directory: Path, published_directory: Path) -> None:
    """Publish a retained export atomically without replacing any destination."""
    rename_directory(staged_directory=staged_directory, published_directory=published_directory, rename_flags=1)


def exchange_directories(*, staged_directory: Path, published_directory: Path) -> None:
    """Keep the current complete bundle visible throughout replacement."""
    rename_directory(staged_directory=staged_directory, published_directory=published_directory, rename_flags=2)
