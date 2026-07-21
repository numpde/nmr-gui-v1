from __future__ import annotations

import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import subprocess
import threading
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
HEALTH_PROBE = ROOT / "docker/containers/shared/check-gui-health.sh"


class GuiHealthProbeTest(unittest.TestCase):
    def test_web_probe_rejects_a_failed_partial_index_transfer(self) -> None:
        class PartialResponseHandler(BaseHTTPRequestHandler):
            def do_HEAD(self) -> None:
                self.send_response(200)
                self.send_header("X-Nmr-Gui-Topology", "web")
                self.end_headers()

            def do_GET(self) -> None:
                body = b'<div id="root"></div><script src="/runtime-config.js">'
                self.send_response(200)
                self.send_header("X-Nmr-Gui-Topology", "web")
                self.send_header("Content-Length", str(len(body) * 2))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format: str, *args: object) -> None:
                pass

        with ThreadingHTTPServer(("127.0.0.1", 8080), PartialResponseHandler) as server:
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            environment = {
                **os.environ,
                "NMR_API_ORIGIN": "https://api.example.test",
                "NMR_GUI_ADMITTED_REVISION": "unadmitted",
            }
            try:
                completed = subprocess.run(
                    [str(HEALTH_PROBE), "web"],
                    check=False,
                    capture_output=True,
                    text=True,
                    env=environment,
                )
            finally:
                server.shutdown()
                thread.join()

        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("could not read http://127.0.0.1:8080/", completed.stderr)


if __name__ == "__main__":
    unittest.main()
