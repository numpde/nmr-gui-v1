from __future__ import annotations

import os
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
HEALTH_PROBE = ROOT / "docker/containers/shared/check-gui-health.sh"


class GuiHealthProbeTest(unittest.TestCase):
    def test_web_probe_rejects_a_failed_partial_index_transfer(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            fake_bin = Path(temporary_directory)
            fake_wget = fake_bin / "wget"
            fake_wget.write_text(
                textwrap.dedent(
                    """\
                    #!/bin/sh
                    set -eu
                    if [ "$1" = "-S" ]; then
                      printf '%s\\n' '  X-Nmr-Gui-Topology: web' >&2
                      exit 0
                    fi
                    output="$3"
                    printf '%s\\n' '<div id="root"></div><script src="/runtime-config.js">' > "$output"
                    exit 1
                    """
                ),
                encoding="utf-8",
            )
            fake_wget.chmod(0o755)
            environment = {
                **os.environ,
                "PATH": f"{fake_bin}:{os.environ['PATH']}",
                "NMR_API_ORIGIN": "https://api.example.test",
                "NMR_GUI_ADMITTED_REVISION": "unadmitted",
            }

            completed = subprocess.run(
                [str(HEALTH_PROBE), "web"],
                check=False,
                capture_output=True,
                text=True,
                env=environment,
            )

        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("could not read http://127.0.0.1:8080/", completed.stderr)


if __name__ == "__main__":
    unittest.main()
