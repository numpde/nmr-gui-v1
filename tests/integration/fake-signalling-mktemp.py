#!/usr/bin/env python3
from __future__ import annotations

import os
import signal
import subprocess
import sys


real_mktemp = os.environ["REAL_MKTEMP"]
created_path = subprocess.check_output(
    [real_mktemp, *sys.argv[1:]],
    text=True,
).strip()
operation_pid = os.getsid(0)
os.kill(operation_pid, signal.SIGTERM)
print(created_path, flush=True)
