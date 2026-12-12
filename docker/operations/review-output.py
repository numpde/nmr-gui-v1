#!/usr/bin/env python3
"""Own the bounded temporary output of the two maintained UI capture lanes."""

import json
import hashlib
import os
from pathlib import Path
import re
import shutil
import signal
import sys
import tarfile

from local_state import Cancelled, cancel, exchange_directories, file_lease, invoke, owned_directory, publish_new_directory

ROOT = Path(__file__).resolve().parents[2]
OWNER = 'nmr-gui-review-v1\n'
LOG_BYTES = 1024 * 1024
CAPTURE_BYTES = 64 * 1024 * 1024
CAPTURE_FILES = 32


def owned_capture(path: Path, *, transient: bool = False) -> bool:
    if not path.exists() and not path.is_symlink():
        return False
    owned_directory(path)
    marker = path / '.owner'
    # Only reserved scratch slots may be empty after a kill before marker write.
    # Published destinations require an owner even when they contain no files.
    if transient and not any(path.iterdir()):
        return True
    if marker.is_symlink() or not marker.is_file() or marker.read_text() != OWNER:
        raise ValueError(f'Review output has no recognized owner and was preserved: {path}')
    return True


def remove_capture(path: Path, *, transient: bool = False):
    if owned_capture(path, transient=transient):
        shutil.rmtree(path)


def publish_capture(pending: Path, destination: Path):
    if owned_capture(destination):
        exchange_directories(pending, destination)
        remove_capture(pending)
    else:
        publish_new_directory(pending, destination)


def capture_size(stage: Path):
    files = []
    for path in stage.rglob('*'):
        if path.is_symlink() or not (path.is_file() or path.is_dir()):
            raise ValueError(f'Review produced an unsupported filesystem entry: {path}')
        if path.is_file():
            files.append(path)
    if len(files) > CAPTURE_FILES or sum(path.stat().st_size for path in files) > CAPTURE_BYTES:
        raise ValueError('Review capture exceeded its 32-file or 64 MiB bound')


def recorded(command: str, stage: Path, lease: int, environment: dict[str, str]) -> int:
    with (stage / f'{command}.log').open('wb') as output:
        return invoke(['make', '--no-print-directory', f'_ui-review/{command}',
                       f'UI_REVIEW_KIND={environment["UI_REVIEW_KIND"]}',
                       f'UI_REVIEW_NAME={environment["UI_REVIEW_CAPTURE_NAME"]}'], lease,
                      output=output, environment=environment, file_limit=LOG_BYTES)


def receive_capture(stream, stage: Path):
    class BoundedStream:
        def __init__(self):
            self.remaining = CAPTURE_BYTES

        def read(self, size):
            chunk = stream.read(min(size, self.remaining + 1))
            self.remaining -= len(chunk)
            if self.remaining < 0:
                raise ValueError('Review archive exceeded its transfer bound')
            return chunk

    count = 0
    size = 0
    with tarfile.open(fileobj=BoundedStream(), mode='r|') as archive:
        for member in archive:
            path = Path(member.name)
            if path == Path('.') and member.isdir():
                continue
            count += 1
            size += member.size
            if count > 24 or size > 48 * 1024 * 1024:
                raise ValueError('Review transfer exceeded its file or byte bound')
            if path.is_absolute() or any(not re.fullmatch(r'[A-Za-z0-9_.-]+', part) or part.startswith('.') for part in path.parts):
                raise ValueError(f'Review transfer contains an unsafe path: {member.name}')
            destination = stage / path
            if member.isdir():
                destination.mkdir(mode=0o700, parents=True, exist_ok=True)
            elif member.isfile() and path.suffix in ('.png', '.json'):
                destination.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                with destination.open('xb') as output, archive.extractfile(member) as source:
                    remaining = member.size
                    while remaining:
                        chunk = source.read(min(remaining, 65536))
                        if not chunk:
                            raise ValueError('Review transfer ended before its declared file size')
                        output.write(chunk)
                        remaining -= len(chunk)
            else:
                raise ValueError(f'Review transfer contains an unsupported entry: {member.name}')


def export_capture(stage: Path, lease: int, environment: dict[str, str]) -> int:
    with (stage / 'export.log').open('wb') as output:
        return invoke(['make', '--no-print-directory', '_ui-review/export',
                       f'UI_REVIEW_KIND={environment["UI_REVIEW_KIND"]}',
                       f'UI_REVIEW_NAME={environment["UI_REVIEW_CAPTURE_NAME"]}'], lease,
                      output=output, environment=environment, file_limit=LOG_BYTES,
                      receive=lambda stream: receive_capture(stream, stage))


def retained_export(pending: Path | None, export: Path):
    """Recover one deterministic sibling stage while holding its parent lease."""
    import fcntl
    parent = owned_directory(export.parent)
    descriptor = os.open(parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    temporary = parent / ('.nmr-gui-review-' + hashlib.sha256(export.name.encode()).hexdigest()[:20] + '.pending')
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        remove_capture(temporary, transient=True)
        if export.exists() or export.is_symlink():
            raise ValueError(f'Explicit review export already exists and was preserved: {export}')
        if pending is None:
            return
        temporary.mkdir(mode=0o700)
        (temporary / '.owner').write_text(OWNER)
        try:
            shutil.copytree(pending, temporary, dirs_exist_ok=True, ignore=shutil.ignore_patterns('.owner'))
            publish_new_directory(temporary, export)
        finally:
            remove_capture(temporary, transient=True)
    finally:
        os.close(descriptor)


def main() -> int:
    kind = os.environ['UI_REVIEW_KIND']
    if kind not in ('welcome', 'references'):
        raise ValueError('Review kind must be welcome or references')
    name = os.environ['UI_REVIEW_CAPTURE_NAME']
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', name):
        raise ValueError('Capture name must be 1 to 64 letters, digits, underscores or hyphens')
    root = owned_directory(ROOT / 'tmp/ui-review' / kind, boundary=ROOT / 'tmp')
    requested = os.environ.get('UI_REVIEW_REQUESTED_DIRECTORY', '')
    export = Path(os.path.abspath(requested)) if requested else None
    if export is not None:
        owned_directory(export.parent)
    with file_lease(root / '.lock') as lease:
        pending = root / '.pending'
        latest = root / 'latest'
        failed = root / 'failed'
        # Ask the existing Compose retirement owner before touching borrowed files.
        environment = {**os.environ, 'UI_REVIEW_OUTPUT_DIR': str(root)}
        status = recorded('retire', root, lease, environment)
        if status:
            raise ValueError(f'Review retirement is unconfirmed, diagnostics at {root / "retire.log"}. Rerun the same review command to retry retirement')
        remove_capture(pending, transient=True)
        if export is not None:
            retained_export(None, export)
        pending.mkdir(mode=0o700)
        (pending / '.owner').write_text(OWNER)
        environment['UI_REVIEW_OUTPUT_DIR'] = str(pending)
        status = 0
        failure = None
        local_retired = True
        try:
            status = recorded('capture', pending, lease, environment)
            transferred = export_capture(pending, lease, environment)
            status = status or transferred
            if not status:
                manifest = pending / (f'{name}-capture.json' if kind == 'welcome' else f'{name}/capture.json')
                if not manifest.is_file():
                    raise ValueError('Review completed without its capture manifest')
            capture_size(pending)
        except Cancelled as error:
            status = error.status
            local_retired = error.retired
        except (OSError, ValueError, tarfile.TarError) as error:
            status = status or getattr(error, 'status', 2)
            failure = str(error)
            local_retired = getattr(error, 'retired', True)
        finally:
            signal.signal(signal.SIGINT, signal.SIG_IGN)
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
            try:
                retired = recorded('retire', pending, lease, environment) if local_retired else 2
            except (OSError, ValueError) as error:
                print(f'Review retirement failed at {pending}: {error}.', file=sys.stderr)
                retired = 2
        if retired:
            print(f'Review retirement is unconfirmed, inputs retained at {pending}. Rerun the same review command to retry retirement.', file=sys.stderr)
            return status or retired
        if failure:
            # Invalid or oversized captures are disposable once the container retires.
            for path in pending.iterdir():
                if path.name not in ('.owner', 'capture.log', 'export.log', 'retire.log'):
                    if path.is_dir() and not path.is_symlink(): shutil.rmtree(path)
                    else: path.unlink()
        (pending / 'result.json').write_text(json.dumps({'status': status, 'error': failure}) + '\n')
        if status:
            try:
                publish_capture(pending, failed)
            except (OSError, ValueError) as error:
                print(f'Failed-capture cleanup is incomplete at {root}: {error}.', file=sys.stderr)
            print(f'Review failed with status {status}. Diagnostics: {failed / "capture.log"}', file=sys.stderr)
            return status
        if export is not None:
            retained_export(pending, export)
        publish_capture(pending, latest)
        remove_capture(failed)
        print(f'Review capture: {export or latest}')
        return 0


if __name__ == '__main__':
    signal.signal(signal.SIGINT, cancel)
    signal.signal(signal.SIGTERM, cancel)
    try:
        status = main()
    except Cancelled as error:
        status = error.status
    except (OSError, ValueError, KeyError) as error:
        print(f'Review output failed: {error}.', file=sys.stderr)
        status = 2
    sys.exit(status)
