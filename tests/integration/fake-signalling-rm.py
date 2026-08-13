#!/usr/bin/env python3
from __future__ import annotations

import os
from pathlib import Path
import signal
import sys


state_path = Path(os.environ["FAKE_SIGNALLING_RM_STATE"])
if not state_path.exists():
    state_path.write_text(sys.argv[-1], encoding="utf-8")
    os.kill(os.getsid(0), signal.SIGTERM)
    raise SystemExit(0)

real_rm = os.environ["REAL_RM"]
os.execv(real_rm, [real_rm, *sys.argv[1:]])
