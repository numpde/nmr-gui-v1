"""Admit checkout-owned directories without following filesystem redirects."""

from contextlib import contextmanager
import fcntl
import ctypes
from pathlib import Path
import resource
import signal
import subprocess
import sys
import time
import os
import stat


def owned_directory(path: Path, *, create: bool = True, boundary: Path | None = None) -> Path:
    if not path.is_absolute() or ".." in path.parts:
        raise ValueError(f"Local state requires an absolute path without parent traversal: {path}")
    boundary = path if boundary is None else boundary
    if not path.is_relative_to(boundary):
        raise ValueError(f"Local state path is outside its owned root: {path}")
    current = Path(path.anchor)
    for component in path.parts[1:]:
        current /= component
        try:
            metadata = current.lstat()
        except FileNotFoundError:
            if not create:
                continue
            try:
                current.mkdir(mode=0o700)
            except FileExistsError:
                pass
            metadata = current.lstat()
        if not stat.S_ISDIR(metadata.st_mode):
            raise ValueError(f"Local state path must be an ordinary directory: {current}")
        if current.is_relative_to(boundary) and (metadata.st_uid != os.getuid() or metadata.st_mode & 0o022):
            raise ValueError(f"Local state ancestor allows another operator to replace state: {current}")
    if path.exists():
        metadata = path.lstat()
        if metadata.st_uid != os.getuid() or metadata.st_mode & 0o022:
            raise ValueError(f"Local state directory must be owned and writable only by the operator: {path}")
    return path


class Cancelled(Exception):
    def __init__(self, signum: int):
        self.status = 128 + signum
        self.retired = True


class CommandFailure(ValueError):
    def __init__(self, message: str, status: int):
        super().__init__(message)
        self.status = status
        self.retired = True


def cancel(signum, _frame):
    raise Cancelled(signum)


def group_running(group: int) -> bool:
    for entry in Path('/proc').iterdir():
        if not entry.name.isdecimal():
            continue
        try:
            fields = (entry / 'stat').read_text(errors='replace').rsplit(')', 1)[1].split()
            if int(fields[2]) == group and fields[0] != 'Z':
                return True
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue
    return False


def invoke(arguments: list[str], lease: int, *, quiet: bool = False, output=None, environment=None, file_limit=None, receive=None) -> int:
    process = subprocess.Popen(
        arguments, start_new_session=True, pass_fds=(lease,),
        stdout=subprocess.PIPE if receive else (subprocess.DEVNULL if quiet else output),
        stderr=output if receive else (subprocess.DEVNULL if quiet else (subprocess.STDOUT if output is not None else None)),
        env=environment,
        preexec_fn=(lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (file_limit, file_limit))) if file_limit else None,
    )
    try:
        if receive:
            receive(process.stdout)
            process.stdout.close()
        status = process.wait()
        status = status if status >= 0 else 128 - status
        if group_running(process.pid):
            raise CommandFailure(f'Local command leader exited with active descendants in group {process.pid}', status or 2)
        return status
    except BaseException as error:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        # A departed leader does not prove that its descendants stopped writing.
        for signum in (signal.SIGTERM, signal.SIGKILL):
            try:
                os.killpg(process.pid, signum)
            except ProcessLookupError:
                continue
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                continue
        until = time.monotonic() + 5
        while group_running(process.pid) and time.monotonic() < until:
            time.sleep(.01)
        if group_running(process.pid):
            root = Path(os.readlink(f'/proc/self/fd/{lease}')).parent
            marker = root / f'.unretired-{process.pid}'
            descriptor = os.open(marker, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
            os.close(descriptor)
            print(f'Local command group {process.pid} has not retired. Inputs must be preserved.', file=sys.stderr)
            error.retired = False
        raise


@contextmanager
def file_lease(lock_path: Path, *, exclusive: bool = True):
    descriptor = os.open(lock_path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        metadata = os.fstat(descriptor)
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != os.getuid() or metadata.st_mode & 0o077 or metadata.st_nlink != 1:
            raise ValueError(f"Local state lease must be a private operator-owned file: {lock_path}")
        fcntl.flock(descriptor, fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)
        for marker in lock_path.parent.glob('.unretired-*'):
            metadata = marker.lstat()
            suffix = marker.name.removeprefix('.unretired-')
            if not suffix.isdecimal() or not stat.S_ISREG(metadata.st_mode) or metadata.st_uid != os.getuid() or metadata.st_size != 0:
                raise ValueError(f'Unrecognized local command recovery record was preserved: {marker}')
            if group_running(int(suffix)):
                raise ValueError(f'Local command group {suffix} has not retired. State preserved at {marker.parent}. Retry the same command after it stops')
            marker.unlink(missing_ok=True)
        yield descriptor
    finally:
        os.close(descriptor)


def rename_directory(source: Path, destination: Path, flags: int) -> None:
    libc = ctypes.CDLL(None, use_errno=True)
    rename = libc.renameat2
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    at_current_directory = -100
    if rename(at_current_directory, os.fsencode(source), at_current_directory, os.fsencode(destination), flags) != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), str(destination))


def publish_new_directory(source: Path, destination: Path) -> None:
    """Publish a retained export atomically without replacing any destination."""
    rename_directory(source, destination, 1)  # RENAME_NOREPLACE


def exchange_directories(source: Path, destination: Path) -> None:
    """Keep the current complete bundle visible throughout replacement."""
    rename_directory(source, destination, 2)  # RENAME_EXCHANGE
