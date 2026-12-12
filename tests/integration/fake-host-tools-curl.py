#!/usr/bin/env python3
"""Serve controlled bootstrap bytes and process faults to disposable fixtures."""

import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

fixture_root = Path(os.environ['FIXTURE_ROOT'])

with (fixture_root / 'downloads').open('a') as download_log:
    download_log.write('download\n')

(fixture_root / 'downloading').touch()

if (fixture_root / 'descendant.py').exists():
    subprocess.Popen([sys.executable, str(fixture_root / 'descendant.py')])

    while not (fixture_root / 'descendant-ready').exists():
        time.sleep(0.01)

while (fixture_root / 'pause').exists():
    time.sleep(0.01)

if (fixture_root / 'fail').exists():
    sys.exit(22)

if (fixture_root / 'corrupt').exists():
    Path(sys.argv[sys.argv.index('-o') + 1]).write_bytes(b'corrupt')
    sys.exit(0)

shutil.copyfile(fixture_root / 'pip-fixture.py', sys.argv[sys.argv.index('-o') + 1])
