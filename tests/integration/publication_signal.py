from __future__ import annotations

import json
import os
from pathlib import Path
import signal
import subprocess
import time
from typing import Mapping, Sequence


def terminate_after_publication_event(
    command: Sequence[str],
    environment: Mapping[str, str],
    state_path: Path,
    event: str,
) -> tuple[int, str]:
    process = subprocess.Popen(
        command,
        env=environment,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
    )
    try:
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            state = json.loads(state_path.read_text(encoding="utf-8"))
            if event in state["events"]:
                break
            if process.poll() is not None:
                raise AssertionError(f"Publisher exited before {event!r}.")
            time.sleep(0.01)
        else:
            raise AssertionError(f"Publisher did not reach {event!r}.")
        os.killpg(process.pid, signal.SIGTERM)
        _, stderr = process.communicate(timeout=5)
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
    if process.returncode is None:
        raise AssertionError("Publisher did not report an exit status.")
    return process.returncode, stderr
