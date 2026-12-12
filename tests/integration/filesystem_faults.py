"""Inject filesystem faults only inside disposable host-tool test processes."""

import os
from pathlib import Path
import shutil
import sys
import time


if Path(sys.argv[0]).name in {'host-tools.py', 'review-output.py', 'supervise-compose-service.py'}:
    fixture_root = Path(os.environ['FIXTURE_ROOT'])
    original_remove_tree = shutil.rmtree
    original_copy_tree = shutil.copytree
    original_fdopen = os.fdopen
    original_link = os.link
    original_unlink = Path.unlink
    original_read_text = Path.read_text
    original_lstat = Path.lstat

    def lstat(path: Path, *arguments: object, **keywords: object):
        pause = fixture_root / 'pause-recovery-check'
        ready = fixture_root / 'recovery-check-paused'

        if path.name.startswith('.unretired-') and pause.exists() and not ready.exists():
            ready.touch()

            while pause.exists():
                time.sleep(0.01)

        return original_lstat(path, *arguments, **keywords)

    def read_text(path: Path, *arguments: object, **keywords: object) -> str:
        fault = fixture_root / 'opaque-process-stat'

        if (path.name == 'stat') and (path.parent.parent == Path('/proc')) and fault.is_file():
            if path.parent.name == original_read_text(fault):
                raise PermissionError('Injected process observation failure')

        return original_read_text(path, *arguments, **keywords)

    def unlink_path(path: Path, *arguments: object, **keywords: object) -> None:
        fault = fixture_root / 'fault-unlink-prefix'

        if fault.is_file() and path.name.startswith(fault.read_text()):
            raise OSError('Injected unlink failure')

        return original_unlink(path, *arguments, **keywords)

    def pause_stop_publication(phase: str) -> None:
        phase_file = fixture_root / 'pause-stop-phase'
        ready = fixture_root / 'stop-publication-paused'

        if not ready.exists() and phase_file.exists() and (phase_file.read_text() == phase):
            ready.touch()

            while phase_file.exists():
                time.sleep(0.01)

    def open_descriptor(descriptor: int, *arguments: object, **keywords: object):
        if Path(f'/proc/self/fd/{descriptor}').readlink().name.startswith('.request-'):
            pause_stop_publication('created')

        return original_fdopen(descriptor, *arguments, **keywords)

    def link_request(source, destination, *arguments: object, **keywords: object) -> None:
        original_link(source, destination, *arguments, **keywords)

        if Path(source).name.startswith('.request-'):
            pause_stop_publication('linked')

    def remove_tree(directory: str | os.PathLike[str], *arguments: object, **keywords: object) -> None:
        """Reject only the cleanup slot selected by the current fixture."""
        fault_file = fixture_root / 'fault-rmtree'

        if fault_file.is_file() and (Path(directory).name == fault_file.read_text()):
            raise OSError('Injected filesystem cleanup failure')

        return original_remove_tree(directory, *arguments, **keywords)

    def copy_tree(
        source_directory: str | os.PathLike[str],
        destination_directory: str | os.PathLike[str],
        *arguments: object,
        **keywords: object,
    ) -> str | os.PathLike[str]:
        """Pause retained export at the real copy boundary for a hard-kill test."""
        destination = Path(destination_directory)

        if destination.name.startswith('.nmr-gui-review-') and (fixture_root / 'pause-export').exists():
            (fixture_root / 'export-copying').touch()
            (destination / 'partial.json').write_text('partial')

            while (fixture_root / 'pause-export').exists():
                time.sleep(0.01)

        return original_copy_tree(source_directory, destination_directory, *arguments, **keywords)

    shutil.rmtree = remove_tree
    shutil.copytree = copy_tree
    os.fdopen = open_descriptor
    os.link = link_request
    Path.unlink = unlink_path
    Path.read_text = read_text
    Path.lstat = lstat
