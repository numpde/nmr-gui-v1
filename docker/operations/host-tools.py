#!/usr/bin/env python3
"""Prepare one pinned archive and load the host tool before releasing its cache."""

import hashlib
import importlib
import os
from pathlib import Path
import pkgutil
import runpy
import shlex
import signal
import stat
import sys
from urllib.request import urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))

from local_state import (
    OWNER_CONFLICT_RECOVERY,
    OperationCancelledError,
    cancel_operation,
    directory_lease,
    owned_directory,
    recognized_owner,
)

sys.path.pop(0)

ROOT = Path(__file__).resolve().parents[2]
OWNER = 'nmr-gui-host-tools-archive-v1\n'
DOWNLOAD_LIMIT = 16 * 1024 * 1024


def pinned_archive() -> tuple[str, str]:
    (requirement, separator, url, digest) = shlex.split(
        (ROOT / 'docker/operations/requirements.host.lock').read_text().replace('\\\n', '')
    )

    if (
        (requirement != 'linux-idmap') or
        (separator != '@') or
        not url.startswith('https://') or
        not digest.startswith('--hash=sha256:')
    ):
        raise ValueError('Host tools require one HTTPS linux-idmap wheel with a pinned SHA-256')

    return (url, digest.removeprefix('--hash=sha256:'))


def private_file(path: Path) -> bool:
    try:
        metadata = path.lstat()
    except FileNotFoundError:
        return False

    if not (
        stat.S_ISREG(metadata.st_mode) and
        (metadata.st_uid == os.getuid()) and
        (metadata.st_nlink == 1) and
        (not metadata.st_mode & 0o077)
    ):
        raise ValueError(f'Host-tool input must be a private operator-owned file: {path}. {OWNER_CONFLICT_RECOVERY}')

    return True


def archive_bytes(*, prepare: bool) -> bytes:
    (url, expected) = pinned_archive()
    cache = owned_directory(ROOT / 'tmp/host-tools', create_missing=prepare, owned_root=ROOT / 'tmp')

    if not cache.exists():
        raise ValueError('Run make host-tools/prepare before writing host outputs')

    with directory_lease(cache):
        if not recognized_owner(cache, owner_text=OWNER, transient=True):
            raise ValueError(f'Host-tool cache has another owner and was preserved: {cache}. {OWNER_CONFLICT_RECOVERY}')

        (cache / '.owner').write_text(OWNER)

        for entry in cache.iterdir():
            if entry.name not in ('.owner', 'linux-idmap.whl', '.pending'):
                raise ValueError(f'Unrecognized host-tool input was preserved: {entry}. {OWNER_CONFLICT_RECOVERY}')

        pending = cache / '.pending'

        if private_file(pending):
            pending.unlink()

        published = cache / 'linux-idmap.whl'

        if private_file(published) and (published.stat().st_size <= DOWNLOAD_LIMIT):
            payload = published.read_bytes()

            if hashlib.sha256(payload).hexdigest() == expected:
                if prepare:
                    load_tool(payload)

                return payload

        if not prepare:
            raise ValueError('Run make host-tools/prepare before writing host outputs')

        try:
            with (
                urlopen(url, timeout=60) as response,
                os.fdopen(
                    os.open(pending, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600),
                    'wb'
                ) as output,
            ):
                remaining = DOWNLOAD_LIMIT

                while chunk := response.read(min(65536, remaining + 1)):
                    remaining -= len(chunk)

                    if remaining < 0:
                        raise ValueError('Host-tool download exceeds its 16 MiB bound')

                    output.write(chunk)

            payload = pending.read_bytes()

            if hashlib.sha256(payload).hexdigest() != expected:
                raise ValueError('Host-tool download does not match its pinned SHA-256')

            load_tool(payload)
            os.replace(pending, published)

            return payload
        finally:
            primary_failure = sys.exc_info()[1]

            try:
                pending.unlink(missing_ok=True)
            except OSError as cleanup_error:
                if primary_failure is None:
                    raise

                print(
                    f'Host-tool cleanup failed at {pending}: {cleanup_error}. Retry the same command.',
                    file=sys.stderr
                )


def load_tool(payload: bytes) -> None:
    """Release every managed filesystem input before the tool can launch work."""
    descriptor = os.memfd_create('nmr-gui-host-tool', os.MFD_CLOEXEC)
    archive_path = f'/proc/self/fd/{descriptor}'

    try:
        with os.fdopen(os.dup(descriptor), 'wb') as archive:
            archive.write(payload)

        sys.path.insert(0, archive_path)
        package = importlib.import_module('linux_idmap')

        for module in pkgutil.walk_packages(package.__path__, 'linux_idmap.'):
            importlib.import_module(module.name)
    finally:
        if archive_path in sys.path:
            sys.path.remove(archive_path)

        os.close(descriptor)

    # Imported packages must not later resolve an unrelated reused descriptor.
    for (name, module) in tuple(sys.modules.items()):
        if ((name == 'linux_idmap') or name.startswith('linux_idmap.')) and hasattr(module, '__path__'):
            module.__path__ = []


def main(arguments: list[str]) -> int:
    if (not arguments) or (arguments[0] not in ('prepare', 'check', 'identity', 'test')):
        raise ValueError('Use host-tools.py prepare, check, identity or test')

    (operation, *parameters) = arguments

    if (operation in ('prepare', 'check')) and parameters:
        raise ValueError('Host-tool preparation and checks take no arguments')

    payload = archive_bytes(prepare=(operation == 'prepare'))

    if operation == 'prepare':
        return 0

    load_tool(payload)

    if operation == 'check':
        return 0

    script = ROOT / (
        'docker/operations/host-output-identity.py'
        if operation == 'identity'
        else 'tests/integration/host_output_identity.py'
    )

    sys.argv = [str(script), *parameters]

    runpy.run_path(str(script), run_name='__main__')

    return 0


if __name__ == '__main__':
    sys.dont_write_bytecode = True

    signal.signal(signal.SIGINT, cancel_operation)
    signal.signal(signal.SIGTERM, cancel_operation)

    try:
        status = main(sys.argv[1:])
    except OperationCancelledError as error:
        status = error.status
    except (OSError, ValueError) as error:
        print(f'Host tools failed: {error}.', file=sys.stderr)
        status = 2

    sys.exit(status)
