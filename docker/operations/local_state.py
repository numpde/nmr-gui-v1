"""Admit private filesystem state and publish complete directories."""

from collections.abc import Iterator
from contextlib import contextmanager, suppress
import ctypes
import fcntl
import os
from pathlib import Path
import stat
from types import FrameType
from typing import NoReturn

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
    """Carry shell cancellation status through the owning cleanup."""

    def __init__(self, signum: int) -> None:
        self.status = 128 + signum


def cancel_operation(signum: int, _frame: FrameType | None) -> NoReturn:
    """Return cancellation through the operation that owns cleanup."""
    raise OperationCancelledError(signum)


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
    """Lease private filesystem state without imposing process supervision."""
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
