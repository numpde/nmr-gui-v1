#!/usr/bin/env python3
"""Delegate real Docker work, then lose one isolated review teardown reply."""

import os
from pathlib import Path
import subprocess
import sys

arguments = sys.argv[1:]
status = subprocess.run([os.environ['NMR_GUI_NATIVE_DOCKER'], *arguments], check=False).returncode

if (
    (status == 0) and
    ('compose' in arguments) and
    ('down' in arguments) and
    ('nmr-gui-ui-review' in arguments) and
    Path(os.environ['NMR_GUI_LOST_REPLY_FLAG']).exists()
):
    print('Injected loss of the completed review teardown reply', file=sys.stderr)
    status = 19

sys.exit(status if status >= 0 else 128 - status)
