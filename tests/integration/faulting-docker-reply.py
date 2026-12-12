#!/usr/bin/env python3
"""Inject one native client interruption or lost reply around real Docker work."""

import os
from pathlib import Path
import subprocess
import sys
import time

arguments = sys.argv[1:]
pause = os.environ.get('NMR_GUI_NATIVE_PAUSE_FLAG')
operation = os.environ.get('NMR_GUI_NATIVE_PAUSE_OPERATION', '').split()

matches = (
    (arguments[: len(operation)] == operation) or
    (
        (operation == ['compose-create']) and (arguments[:1] == ['compose']) and ('create' in arguments)
    )
)

if pause and matches and Path(pause).exists():
    Path(pause + '.ready').write_text(str(os.getppid()))

    while Path(pause).exists():
        time.sleep(0.01)

owner = os.environ.get('NMR_GUI_NATIVE_OWNER_PID')

if owner and ((arguments[:2] == ['start', '--attach']) or (arguments[:1] == ['ps'])):
    Path(owner).write_text(str(os.getppid()))

status = subprocess.run([os.environ['NMR_GUI_NATIVE_DOCKER'], *arguments], check=False).returncode

if (
    (status == 0) and
    (arguments[:2] == ['rm', '--force']) and
    Path(os.environ.get('NMR_GUI_LOST_REPLY_FLAG', '/nonexistent-native-fault')).exists()
):
    print('Injected loss of the completed review teardown reply', file=sys.stderr)
    status = 19

if pause and matches:
    Path(pause + '.reply').write_text(str(status))

sys.exit(status if status >= 0 else 128 - status)
