#!/usr/bin/env python3
"""Inject deterministic copy failures into API contract publication tests."""

from pathlib import Path
import os
import subprocess
import sys


if os.environ.get("FAKE_CP_CORRUPT") == "1":
    Path(sys.argv[-1]).write_bytes(b"corrupt")
    raise SystemExit(0)

count_path = Path(os.environ["FAKE_CP_COUNT"])
count = int(count_path.read_text(encoding="utf-8")) if count_path.exists() else 0
count += 1
count_path.write_text(str(count), encoding="utf-8")
fail_at = int(os.environ["FAKE_CP_FAIL_AT"])
command = [os.environ["REAL_CP"], *sys.argv[1:]]
if count == fail_at:
    if os.environ.get("FAKE_CP_MUTATE") == "1":
        subprocess.run(command, check=True)
    raise SystemExit(71)
raise SystemExit(subprocess.run(command, check=False).returncode)
