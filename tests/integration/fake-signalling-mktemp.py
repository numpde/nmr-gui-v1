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
if os.environ.get("FAKE_MKTEMP_SIGNAL_GROUP") == "1":
    os.killpg(os.getpgrp(), getattr(signal, os.environ.get("FAKE_MKTEMP_SIGNAL", "SIGTERM")))
else:
    os.kill(os.getsid(0), signal.SIGTERM)
print(created_path, flush=True)
