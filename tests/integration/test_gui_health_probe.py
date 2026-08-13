from __future__ import annotations

import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import signal
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
HEALTH_PROBE = ROOT / "docker/containers/shared/check-gui-health.sh"
TEST_COMMAND = ROOT / "tests/integration/health-probe-test-command.py"


class GuiHealthProbeTest(unittest.TestCase):
    def test_web_probe_names_an_unavailable_entry_asset(self) -> None:
        runtime_config = (
            'window.__NMR_GUI_RUNTIME_CONFIG__ = '
            '{"nmrApiOrigin":"https://api.example.test","sourceCommit":null};\n'
        ).encode()

        class MissingAssetHandler(BaseHTTPRequestHandler):
            def do_HEAD(self) -> None:
                if self.path == "/":
                    self.send_response(200)
                    self.send_header("X-Nmr-Gui-Topology", "web")
                else:
                    self.send_response(404)
                self.end_headers()

            def do_GET(self) -> None:
                if self.path == "/":
                    body = (
                        b'<div id="root"></div>'
                        b'<script src="/runtime-config.js"></script>'
                        b'<script type="module" src="/assets/app-test.js"></script>'
                    )
                elif self.path == "/runtime-config.js":
                    body = runtime_config
                else:
                    self.send_response(404)
                    self.end_headers()
                    return
                self.send_response(200)
                if self.path == "/":
                    self.send_header("X-Nmr-Gui-Topology", "web")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format: str, *args: object) -> None:
                pass

        with ThreadingHTTPServer(("127.0.0.1", 8080), MissingAssetHandler) as server:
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
        self.assertIn(
            "could not read headers from /assets/app-test.js",
            completed.stderr,
        )

    def test_web_probe_stops_receiving_an_oversized_response(self) -> None:
        class OversizedResponseHandler(BaseHTTPRequestHandler):
            response_bytes = 8 * 1024 * 1024
            bytes_sent = 0
            client_disconnected = False

            def do_HEAD(self) -> None:
                self.send_response(200)
                self.send_header("X-Nmr-Gui-Topology", "web")
                self.end_headers()

            def do_GET(self) -> None:
                self.send_response(200)
                self.send_header("X-Nmr-Gui-Topology", "web")
                self.end_headers()
                chunk = b"x" * 16384
                try:
                    while type(self).bytes_sent < type(self).response_bytes:
                        self.wfile.write(chunk)
                        self.wfile.flush()
                        type(self).bytes_sent += len(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    type(self).client_disconnected = True

            def log_message(self, format: str, *args: object) -> None:
                pass

        with ThreadingHTTPServer(("127.0.0.1", 8080), OversizedResponseHandler) as server:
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
        self.assertIn("exceeded 65536 bytes", completed.stderr)
        self.assertTrue(
            OversizedResponseHandler.client_disconnected,
            "health probe received the complete oversized response",
        )
        self.assertLess(
            OversizedResponseHandler.bytes_sent,
            OversizedResponseHandler.response_bytes,
        )

    def test_interrupts_stop_the_probe_while_a_health_request_is_pending(self) -> None:
        for interrupt, expected_status in (
            (signal.SIGINT, 130),
            (signal.SIGTERM, 143),
        ):
            with self.subTest(interrupt=interrupt.name), tempfile.TemporaryDirectory() as directory:
                temporary_directory = Path(directory)
                command_directory = temporary_directory / "bin"
                command_directory.mkdir()
                (command_directory / "wget").symlink_to(TEST_COMMAND)
                (command_directory / "rm").symlink_to(TEST_COMMAND)
                request_log = temporary_directory / "requests"
                cleanup_marker = temporary_directory / "cleanup"
                environment = {
                    **os.environ,
                    "PATH": f"{command_directory}:{os.environ['PATH']}",
                    "HEALTH_REQUEST_LOG": str(request_log),
                    "HEALTH_CLEANUP_MARKER": str(cleanup_marker),
                    "HEALTH_CLEANUP_STATUS": "17",
                    "NMR_API_ORIGIN": "https://api.example.test",
                    "NMR_GUI_ADMITTED_REVISION": "unadmitted",
                }
                process = subprocess.Popen(
                    [str(HEALTH_PROBE), "web"],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    env=environment,
                    start_new_session=True,
                )
                try:
                    deadline = time.monotonic() + 5
                    while not request_log.exists() and time.monotonic() < deadline:
                        time.sleep(0.01)
                    self.assertTrue(request_log.exists(), "health request did not start")

                    os.killpg(process.pid, interrupt)
                    stdout, stderr = process.communicate(timeout=5)
                finally:
                    if process.poll() is None:
                        os.killpg(process.pid, signal.SIGKILL)
                        process.wait(timeout=5)

                self.assertEqual(process.returncode, expected_status, stderr)
                self.assertEqual(stdout, "")
                self.assertIn("temporary workspace could not be removed", stderr)
                self.assertEqual(request_log.read_text(encoding="utf-8"), "request\n")
                self.assertTrue(cleanup_marker.exists(), "signal exit did not run cleanup")

    def test_cleanup_failure_becomes_the_result_of_an_otherwise_healthy_probe(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            temporary_directory = Path(directory)
            command_directory = temporary_directory / "bin"
            command_directory.mkdir()
            (command_directory / "node").symlink_to(TEST_COMMAND)
            (command_directory / "rm").symlink_to(TEST_COMMAND)
            cleanup_marker = temporary_directory / "cleanup"
            environment = {
                **os.environ,
                "PATH": f"{command_directory}:{os.environ['PATH']}",
                "HEALTH_CLEANUP_MARKER": str(cleanup_marker),
                "HEALTH_CLEANUP_STATUS": "17",
                "NMR_API_ORIGIN": "https://api.example.test",
                "NMR_GUI_ADMITTED_REVISION": "unadmitted",
            }

            completed = subprocess.run(
                [str(HEALTH_PROBE), "dev"],
                check=False,
                capture_output=True,
                text=True,
                env=environment,
            )
            cleanup_ran = cleanup_marker.exists()

        self.assertEqual(completed.returncode, 17)
        self.assertIn("temporary workspace could not be removed", completed.stderr)
        self.assertTrue(cleanup_ran)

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
