"""Pause native ownership transitions inside a disposable test owner."""

from pathlib import Path
import os
import subprocess
import sys
import time
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]

sys.path.insert(0, str(ROOT / 'docker/operations'))
import local_state as state

(root, phase) = (Path(sys.argv[1]), sys.argv[2])
original_mkdir = Path.mkdir
original_symlink = Path.symlink_to
original_touch = Path.touch
original_popen = subprocess.Popen
original_write_text = Path.write_text


def pause():
    (root / 'paused').write_text(str(os.getpid()))

    while (root / 'gate').exists():
        time.sleep(0.01)


def mkdir(path, *args, **kwargs):
    original_mkdir(path, *args, **kwargs)

    if (
        ((phase == 'record-created') and path.name.startswith('.consumer-')) or
        (
            (phase == 'group-created') and path.name.startswith('nmr-gui-')
        )
    ):
        pause()


def symlink(path, *args, **kwargs):
    original_symlink(path, *args, **kwargs)

    if (phase == 'path-recorded') and (path.name == 'cgroup'):
        pause()


def touch(path, *args, **kwargs):
    original_touch(path, *args, **kwargs)

    if (phase == 'identity-recorded') and path.name.startswith('identity-'):
        pause()


def write_text(path, *args, **kwargs):
    result = original_write_text(path, *args, **kwargs)

    if (phase == 'recover-after-kill') and (path.name == 'cgroup.kill'):
        pause()

    return result


def popen(arguments, **kwargs):
    arguments = list(arguments)

    if phase in ('before-entry', 'after-entry'):
        barrier = (
            f'import pathlib,time,os; root=pathlib.Path({str(root)!r}); '
            f'(root/"paused").write_text(str(os.getpid())); '
            f'exec("while (root/\\"gate\\").exists(): time.sleep(.01)"); '
        )

        if phase == 'before-entry':
            arguments[3] = barrier + arguments[3]
        else:
            arguments[3] = arguments[3].replace('os.execvp', barrier + 'os.execvp')

    return original_popen(arguments, **kwargs)


with (
    patch.object(Path, 'mkdir', mkdir),
    patch.object(Path, 'symlink_to', symlink),
    patch.object(Path, 'touch', touch),
    patch.object(Path, 'write_text', write_text),
    patch.object(subprocess, 'Popen', popen),
):
    with state.file_lease(root / '.lock') as lease:
        state.invoke(
            [
                sys.executable,
                '-I',
                '-c',
                f'from pathlib import Path; import os,time; root=Path({str(root)!r}); '
                f'(root/"started").write_text(str(os.getpid())); '
                f'time.sleep(60)',
            ],
            lease,
        )
