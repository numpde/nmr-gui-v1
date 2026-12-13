"""Disposable probes for API preparation and its Make handoff."""

import json
import os
from pathlib import Path
import sys
import time


if sys.argv[1:] == ["fixture-generation"]:
    fixture = Path.cwd()

    (fixture / "tmp/generation-started").touch()
    deadline = time.monotonic() + 5

    while not (fixture / "tmp/release-generation").exists():
        if time.monotonic() >= deadline:
            raise SystemExit("Fixture generation was not released")

        time.sleep(0.02)

    (fixture / "app/src/generated/nmr-api/contract.txt").write_text(
        (fixture / "upstream/nmr-api/source.txt").read_text()
    )

    raise SystemExit(0)


Path(os.environ["API_SOURCE_UPDATE_PROBE"]).write_text(
    json.dumps(
        {
            "revision": os.environ.get("NMR_GUI_API_UPDATE_REVISION"),
            "repository": os.environ.get("NMR_GUI_API_UPDATE_REPOSITORY"),
            "argv": sys.argv[1:],
        }
    )
)

if (os.environ.get("API_SOURCE_UPDATE_EXECUTE") == "1") and ("--" in sys.argv):
    command = sys.argv[sys.argv.index("--") + 1 :]

    os.execvp(command[0], command)
