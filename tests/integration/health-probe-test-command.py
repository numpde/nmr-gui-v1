#!/usr/bin/env python3
from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path


command = Path(sys.argv[0]).name
if command == "wget":
    with Path(os.environ["HEALTH_REQUEST_LOG"]).open("a", encoding="utf-8") as log:
        log.write("request\n")
    while True:
        time.sleep(60)
elif command == "rm":
    Path(os.environ["HEALTH_CLEANUP_MARKER"]).write_text("cleanup\n", encoding="utf-8")
    completed = subprocess.run(["/bin/rm", *sys.argv[1:]], check=False)
    configured_status = int(os.environ.get("HEALTH_CLEANUP_STATUS", "0"))
    raise SystemExit(configured_status or completed.returncode)
elif command == "node":
    raise SystemExit(0)
else:
    raise SystemExit(f"unsupported health-probe test command: {command}")
