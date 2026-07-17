from __future__ import annotations

import http.client
import importlib.util
import socket
import threading
import unittest
from collections.abc import Callable
from pathlib import Path
from types import ModuleType
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parents[2]
PROXY_SOURCE = (
    ROOT / "docker/containers/https-egress-proxy/https_egress_proxy.py"
)


def load_proxy() -> ModuleType:
    spec = importlib.util.spec_from_file_location("https_egress_proxy", PROXY_SOURCE)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load proxy source from {PROXY_SOURCE}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


PROXY = load_proxy()


class HttpsEgressProxyPolicyTest(unittest.TestCase):
    def require_target(self, target: str) -> tuple[str, int]:
        host, port = PROXY.parse_connect_target(target)
        PROXY.require_allowed_target(host, port)
        return host, port

    def assert_rejected(
        self, operation: Callable[[], object], expected_status: int
    ) -> None:
        with self.assertRaises(PROXY.ProxyRejected) as raised:
            operation()
        self.assertEqual(raised.exception.status_code, expected_status)

    def test_http_surface_exposes_only_health_and_connect(self) -> None:
        server = PROXY.http.server.ThreadingHTTPServer(
            ("127.0.0.1", 0), PROXY.Handler
        )
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            host, port = server.server_address
            requests = (
                ("GET", "/healthz", 204),
                ("GET", "/", 405),
                ("POST", "/healthz", 405),
                ("CONNECT", "example.test:443", 403),
            )
            for method, target, expected_status in requests:
                with self.subTest(method=method, target=target):
                    connection = http.client.HTTPConnection(host, port, timeout=2)
                    connection.request(method, target)
                    response = connection.getresponse()
                    response.read()
                    connection.close()
                    self.assertEqual(response.status, expected_status)
        finally:
            server.shutdown()
            thread.join()
            server.server_close()

    def test_only_the_npm_registry_https_authority_is_allowed(self) -> None:
        self.assertEqual(
            self.require_target("REGISTRY.NPMJS.ORG.:443"),
            ("registry.npmjs.org", 443),
        )

        rejected_targets = (
            ("example.test:443", 403),
            ("registry.npmjs.org:80", 403),
            ("registry.npmjs.org", 400),
            ("registry.npmjs.org:443/path", 400),
            ("registry.npmjs.org:443\t", 400),
            (f"{'x' * 258}:443", 400),
        )
        for target, status in rejected_targets:
            with self.subTest(target=target):
                self.assert_rejected(
                    lambda target=target: self.require_target(target), status
                )

    def test_dns_results_must_all_be_global_addresses(self) -> None:
        global_results = [
            (
                socket.AF_INET6,
                socket.SOCK_STREAM,
                6,
                "",
                ("2606:4700:4700::1111", 443, 0, 0),
            ),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443)),
        ]
        with patch.object(PROXY.socket, "getaddrinfo", return_value=global_results):
            addresses = PROXY.resolve_global_addresses("registry.npmjs.org", 443)

        self.assertEqual(
            [address[3][0] for address in addresses],
            ["8.8.8.8", "2606:4700:4700::1111"],
        )

        mixed_results = [
            global_results[1],
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443)),
        ]
        with patch.object(PROXY.socket, "getaddrinfo", return_value=mixed_results):
            self.assert_rejected(
                lambda: PROXY.resolve_global_addresses("registry.npmjs.org", 443),
                403,
            )

    def test_dns_failure_and_unusable_results_fail_closed(self) -> None:
        with patch.object(
            PROXY.socket,
            "getaddrinfo",
            side_effect=socket.gaierror("no answer"),
        ):
            self.assert_rejected(
                lambda: PROXY.resolve_global_addresses("registry.npmjs.org", 443),
                502,
            )

        unsupported_results = [
            (socket.AF_UNIX, socket.SOCK_STREAM, 0, "", "ignored")
        ]
        with patch.object(PROXY.socket, "getaddrinfo", return_value=unsupported_results):
            self.assert_rejected(
                lambda: PROXY.resolve_global_addresses("registry.npmjs.org", 443),
                502,
            )

    def test_socket_creation_failure_is_an_upstream_failure(self) -> None:
        addresses = [
            (socket.AF_INET, socket.SOCK_STREAM, 6, ("8.8.8.8", 443))
        ]
        with patch.object(PROXY.socket, "socket", side_effect=OSError("unavailable")):
            self.assert_rejected(lambda: PROXY.connect_first(addresses), 502)

    def test_address_attempts_share_one_connection_deadline(self) -> None:
        addresses = [
            (socket.AF_INET, socket.SOCK_STREAM, 6, ("8.8.8.8", 443)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, ("1.1.1.1", 443)),
        ]
        first = Mock()
        first.connect.side_effect = OSError("unreachable")
        second = Mock()
        second.connect.side_effect = OSError("unreachable")

        with (
            patch.object(PROXY.time, "monotonic", side_effect=[100.0, 100.0, 104.0]),
            patch.object(PROXY.socket, "socket", side_effect=[first, second]),
        ):
            self.assert_rejected(lambda: PROXY.connect_first(addresses), 502)

        first.settimeout.assert_called_once_with(10.0)
        second.settimeout.assert_called_once_with(6.0)

    def test_expired_connection_deadline_stops_address_attempts(self) -> None:
        addresses = [
            (socket.AF_INET, socket.SOCK_STREAM, 6, ("8.8.8.8", 443)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, ("1.1.1.1", 443)),
        ]
        first = Mock()
        first.connect.side_effect = OSError("timed out")

        with (
            patch.object(PROXY.time, "monotonic", side_effect=[100.0, 100.0, 111.0]),
            patch.object(PROXY.socket, "socket", return_value=first) as socket_factory,
        ):
            self.assert_rejected(lambda: PROXY.connect_first(addresses), 502)

        socket_factory.assert_called_once()

    def test_connect_handler_does_not_launder_programming_errors(self) -> None:
        handler = Mock(path="registry.npmjs.org:443")
        with patch.object(
            PROXY,
            "parse_connect_target",
            side_effect=RuntimeError("implementation defect"),
        ):
            with self.assertRaisesRegex(RuntimeError, "implementation defect"):
                PROXY.Handler.do_CONNECT(handler)

        handler.send_error.assert_not_called()

    def test_connect_first_rejects_an_impossible_empty_plan(self) -> None:
        with self.assertRaisesRegex(ValueError, "at least one admitted address"):
            PROXY.connect_first([])


if __name__ == "__main__":
    unittest.main()
