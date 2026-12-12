"""Admit private state, lease native consumers and publish complete directories."""

from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager, suppress
import ctypes
import fcntl
import hashlib
import errno
import os
import re
from pathlib import Path
import signal
import stat
import subprocess
import sys
import time
import uuid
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


CGROUP_MOUNT = Path('/sys/fs/cgroup')


def delegated_cgroup() -> Path:
    """Find the existing writable delegation containing this operator."""

    unified_membership = next(
        (
            line[3:]
            for line in Path('/proc/self/cgroup').read_text().splitlines()
            if line.startswith('0::')
        ),
        None
    )

    if (unified_membership is not None) and (CGROUP_MOUNT / 'cgroup.controllers').is_file():
        current_cgroup = CGROUP_MOUNT / unified_membership.lstrip('/')

        writable_ancestors = [
            ancestor_cgroup
            for ancestor_cgroup in [current_cgroup, *current_cgroup.parents]
            if
            ancestor_cgroup.is_relative_to(CGROUP_MOUNT) and
            os.access(ancestor_cgroup, os.W_OK) and
            os.access(ancestor_cgroup / 'cgroup.procs', os.W_OK)
        ]

        if writable_ancestors:
            return writable_ancestors[0]

    raise ValueError(
        'Local tools require a writable cgroup v2 delegation containing the operator. '
        'Ask the host administrator to delegate a subtree, then rerun the same command'
    )


def consumer_group_name(consumer_record: Path) -> str:
    """Bind each unique native group to its checkout state directory."""
    state_identity = hashlib.sha256(os.fsencode(consumer_record.parent)).hexdigest()[:20]

    return f'nmr-gui-{state_identity}-{consumer_record.name.removeprefix(".consumer-")}'


def recorded_group(consumer_record: Path) -> Path | None:
    """Read atomic metadata as data, never follow its symlink as a file path."""

    if not re.fullmatch(r'\.consumer-[0-9a-f]{32}', consumer_record.name):
        raise ValueError(f'Unrecognized command lifetime record: {consumer_record}. {OWNER_CONFLICT_RECOVERY}')

    owned_directory(consumer_record)
    record_entries = list(consumer_record.iterdir())

    if not record_entries:
        return None  # Interrupted before any cgroup or consumer could exist.

    identity_receipts = [entry for entry in record_entries if re.fullmatch(r'identity-[0-9]+-[0-9]+', entry.name)]

    if (
        (len(identity_receipts) > 1) or
        (len(record_entries) != (1 + len(identity_receipts))) or
        not (consumer_record / 'cgroup').is_symlink()
    ):
        raise ValueError(f'Unrecognized command lifetime record: {consumer_record}. {OWNER_CONFLICT_RECOVERY}')

    command_group = (consumer_record / 'cgroup').readlink()

    if (
        not command_group.is_absolute() or
        not command_group.is_relative_to(CGROUP_MOUNT) or
        ('..' in command_group.parts) or
        (command_group.name != consumer_group_name(consumer_record)) or
        (command_group.resolve() != command_group)
    ):
        raise ValueError(f'Unrecognized command cgroup at {consumer_record}. {OWNER_CONFLICT_RECOVERY}')

    if command_group.exists():
        group_stat = command_group.stat()

        if (
            (group_stat.st_uid != os.getuid()) or
            (group_stat.st_mode & 0o077) or
            (group_stat.st_dev != CGROUP_MOUNT.stat().st_dev)
        ):
            raise ValueError(f'Command cgroup ownership conflict at {command_group}. {OWNER_CONFLICT_RECOVERY}')

        if identity_receipts:
            identity_receipt = identity_receipts[0]
            identity_stat = identity_receipt.lstat()

            if (
                (identity_receipt.name != f'identity-{group_stat.st_dev}-{group_stat.st_ino}') or
                not stat.S_ISREG(identity_stat.st_mode) or
                (identity_stat.st_nlink != 1) or
                (identity_stat.st_uid != os.getuid()) or
                (identity_stat.st_mode & 0o077) or
                (identity_stat.st_size != 0)
            ):
                raise ValueError(f'Command cgroup identity conflict at {consumer_record}. {OWNER_CONFLICT_RECOVERY}')
        elif not cgroup_empty(command_group):
            # Creation never starts a consumer before recording the inode.
            raise ValueError(f'Unrecognized populated command cgroup at {command_group}. {OWNER_CONFLICT_RECOVERY}')

    return command_group


def cgroup_empty(command_group: Path) -> bool:
    """Use the kernel subtree population fact rather than process identifiers."""

    return (dict(line.split() for line in (command_group / 'cgroup.events').read_text().splitlines())['populated'] == '0')


def retire_consumer(consumer_record: Path) -> None:
    """Kill only the recorded subtree and remove its receipt after empty proof."""
    command_group = recorded_group(consumer_record)

    if (command_group is not None) and command_group.exists():
        retirement_deadline = time.monotonic() + 5

        while True:
            if any(consumer_record.glob('identity-*')):
                (command_group / 'cgroup.kill').write_text('1')

            if cgroup_empty(command_group):
                try:
                    for child in sorted(command_group.rglob('*'), reverse=True):
                        if child.is_dir():
                            child.rmdir()

                    command_group.rmdir()
                    break
                except OSError as error:
                    if error.errno != errno.EBUSY:
                        raise

            if time.monotonic() >= retirement_deadline:
                raise ValueError(f'Command retirement is unconfirmed at {command_group}. Inputs retained. Retry the same command')

            time.sleep(0.01)

    for identity_receipt in consumer_record.glob('identity-*'):
        identity_receipt.unlink()

    (consumer_record / 'cgroup').unlink(missing_ok=True)
    consumer_record.rmdir()


def recover_consumers(state_directory: Path) -> None:
    """Recover dead owners while preserving other active shared admissions."""

    with directory_lease(state_directory):
        for consumer_record in state_directory.glob('.consumer-*'):
            owned_directory(consumer_record)
            owner_descriptor = os.open(consumer_record, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)

            try:
                try:
                    fcntl.flock(owner_descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    continue

                retire_consumer(consumer_record)
            finally:
                os.close(owner_descriptor)


@contextmanager
def consumer_cgroup(state_directory: Path) -> Iterator[Path]:
    """Record lifetime before launch and keep the owner lock out of descendants."""
    delegation_root = delegated_cgroup()
    consumer_record = state_directory / f'.consumer-{uuid.uuid4().hex}'
    owner_descriptor = None
    primary_failure = None

    try:
        with directory_lease(state_directory):
            consumer_record.mkdir(mode=0o700)
            owner_descriptor = os.open(consumer_record, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)

            fcntl.flock(owner_descriptor, fcntl.LOCK_EX)
            command_group = delegation_root / consumer_group_name(consumer_record)

            # Symlink creation is atomic even across SIGKILL. It is a receipt,
            # never a destination followed by file IO. No partial path is parsed.
            (consumer_record / 'cgroup').symlink_to(command_group)

            try:
                command_group.mkdir(mode=0o700)
            except FileExistsError:
                # A failed creation never authorizes cleanup of that object.
                (consumer_record / 'cgroup').unlink()

                raise

            try:
                # Probe the kernel operation on our empty group. Permission bits
                # alone do not establish support in every cgroup domain.
                (command_group / 'cgroup.kill').write_text('1')
            except OSError as prerequisite_error:
                raise ValueError(
                    f'Local tools require writable cgroup.kill below {delegation_root}: {prerequisite_error}. '
                    f'Use a delegation with subtree kill support, then rerun the same command'
                ) from prerequisite_error

            group_stat = command_group.stat()

            (consumer_record / f'identity-{group_stat.st_dev}-{group_stat.st_ino}').touch(mode=0o600, exist_ok=False)

        yield command_group
    except BaseException as failure:
        primary_failure = failure

        raise
    finally:
        previous_handlers = {
            signum: signal.signal(signum, signal.SIG_IGN)
            for signum in (signal.SIGINT, signal.SIGTERM)
        }

        try:
            with directory_lease(state_directory):
                if consumer_record.exists():
                    retire_consumer(consumer_record)
        except (OSError, ValueError) as retirement_error:
            if primary_failure is None:
                retirement_error.retired = False

                raise

            primary_failure.retired = False

            print(f'Command inputs retained at {state_directory}: {retirement_error}', file=sys.stderr)
        finally:
            if owner_descriptor is not None:
                os.close(owner_descriptor)

            for (signum, handler) in previous_handlers.items():
                signal.signal(signum, handler)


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
    """Run inside a recoverable cgroup before any target code executes."""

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

    state = Path(f'/proc/self/fd/{lease_descriptor}').readlink().parent

    exit_status = 0

    try:
        with consumer_cgroup(state) as group:
            # The wrapper joins before exec. Killing the owner before entry either
            # leaves a member in the recorded group or removes the group first, in
            # which case entry fails and the workload never runs.
            command_arguments = [
                sys.executable,
                '-I',
                '-c',
                'import os, pathlib, sys; '
                'pathlib.Path(sys.argv[1], "cgroup.procs").write_text(str(os.getpid())); '
                'os.execvp(sys.argv[2], sys.argv[2:])',
                str(group),
                *command_arguments,
            ]

            command_process = subprocess.Popen(
                command_arguments,
                start_new_session=True,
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

                if not cgroup_empty(group):
                    raise CommandExecutionError(f'Local command left active descendants in {group}', exit_status or 2)

                return exit_status
            except BaseException:
                # Also stop a wrapper that has not reached cgroup entry yet. The
                # context then kills the whole subtree and proves it empty.
                command_process.kill()

                with suppress(subprocess.TimeoutExpired):
                    command_process.wait(timeout=5)

                raise

    except (OSError, ValueError) as command_error:
        # A retirement failure must not replace a command failure already known.
        if exit_status:
            command_error.status = exit_status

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

        recover_consumers(lock_path.parent)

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
