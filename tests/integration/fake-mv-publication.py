#!/usr/bin/env python3
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys
import time


count_path = Path(os.environ["FAKE_MV_COUNT"])
count = int(count_path.read_text(encoding="utf-8")) if count_path.exists() else 0
count += 1
count_path.write_text(f"{count}\n", encoding="utf-8")

real_mv = os.environ["REAL_MV"]
failed_calls = {
    int(value)
    for value in os.environ["FAKE_MV_FAIL_CALLS"].split(",")
    if value
}
blocked_calls = {
    int(value)
    for value in os.environ.get("FAKE_MV_BLOCK_CALLS", "").split(",")
    if value
}
if count in blocked_calls:
    Path(os.environ["FAKE_MV_BLOCKED"]).write_text(f"{count}\n", encoding="utf-8")
    while True:
        time.sleep(60)
if count in failed_calls:
    if os.environ["FAKE_MV_MUTATE"] == "1":
        subprocess.run([real_mv, *sys.argv[1:]], check=True)
    raise SystemExit(1)

os.execv(real_mv, [real_mv, *sys.argv[1:]])
