#!/usr/bin/env python3
"""Confine dependency-fetch CONNECT tunnels to the public npm registry."""

from __future__ import annotations

import http.server
import ipaddress
import os
import re
import select
import selectors
import socket
import sys
import time


ALLOWED_CONNECT_TARGET = ("registry.npmjs.org", 443)
LISTEN_HOST = os.environ.get("HTTPS_EGRESS_PROXY_HOST", "127.0.0.1")
CONNECT_TIMEOUT_SECONDS = 10.0
TUNNEL_IDLE_TIMEOUT_SECONDS = 60.0
BUFFER_BYTES = 64 * 1024
MAX_CONNECT_TARGET_BYTES = 261
PORT_RE = re.compile(r"^[0-9]+$")


class ProxyRejected(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def parse_listen_port(value: str) -> int:
    if PORT_RE.fullmatch(value) is None:
        raise ValueError(f"HTTPS_EGRESS_PROXY_PORT must be numeric: {value!r}")

    port = int(value)
    if not 1 <= port <= 65535:
        raise ValueError(f"HTTPS_EGRESS_PROXY_PORT must be in 1..65535: {port}")

    return port


LISTEN_PORT = parse_listen_port(os.environ.get("HTTPS_EGRESS_PROXY_PORT", "8080"))


def normalize_host(host: str) -> str:
    normalized = host.strip().lower().rstrip(".")
    if not normalized:
        raise ProxyRejected("host is empty")
    return normalized


def parse_connect_target(target: str) -> tuple[str, int]:
    if len(target.encode("utf-8")) > MAX_CONNECT_TARGET_BYTES:
        raise ProxyRejected("CONNECT target is too large")
    if any(ord(char) < 0x21 or ord(char) == 0x7F for char in target):
        raise ProxyRejected("CONNECT target contains invalid characters")

    if target.startswith("["):
        host, separator, port_text = target.rpartition("]:")
        if not separator:
            raise ProxyRejected("CONNECT target must include a port")
        host = host[1:]
    else:
        host, separator, port_text = target.rpartition(":")
        if not separator:
            raise ProxyRejected("CONNECT target must include a port")

    if not host:
        raise ProxyRejected("CONNECT target is missing a host")
    if PORT_RE.fullmatch(port_text) is None:
        raise ProxyRejected("CONNECT target has an invalid port")

    port = int(port_text)
    if port != ALLOWED_CONNECT_TARGET[1]:
        raise ProxyRejected("CONNECT target must use port 443", 403)

    return normalize_host(host), port


def require_allowed_target(host: str, port: int) -> None:
    if (normalize_host(host), port) != ALLOWED_CONNECT_TARGET:
        raise ProxyRejected(f"CONNECT target is not allowlisted: {host}:{port}", 403)


def resolve_global_addresses(
    host: str, port: int
) -> list[tuple[int, int, int, tuple[str, int] | tuple[str, int, int, int]]]:
    try:
        addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ProxyRejected(f"DNS lookup failed: {exc}", 502) from exc

    accepted: dict[str, tuple[int, int, int, tuple[str, int] | tuple[str, int, int, int]]] = {}
    rejected: set[str] = set()
    for family, socktype, proto, _canonname, sockaddr in addresses:
        if family not in (socket.AF_INET, socket.AF_INET6):
            continue

        ip = ipaddress.ip_address(sockaddr[0])
        if ip.is_global:
            accepted.setdefault(str(ip), (family, socktype, proto, sockaddr))
        else:
            rejected.add(str(ip))

    if rejected:
        raise ProxyRejected(
            f"CONNECT target resolved to non-global address {', '.join(sorted(rejected))}",
            403,
        )
    if not accepted:
        raise ProxyRejected("CONNECT target did not resolve to a usable global address", 502)

    return [
        accepted[ip]
        for ip in sorted(accepted, key=lambda value: (":" in value, value))
    ]


def connect_first(
    addresses: list[tuple[int, int, int, tuple[str, int] | tuple[str, int, int, int]]]
) -> socket.socket:
    """Try an admitted address plan within one total connection deadline."""

    if not addresses:
        raise ValueError("connect_first requires at least one admitted address")

    deadline = time.monotonic() + CONNECT_TIMEOUT_SECONDS
    last_error: OSError | None = None
    for family, socktype, proto, sockaddr in addresses:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            last_error = TimeoutError("connection deadline expired")
            break
        connection: socket.socket | None = None
        try:
            connection = socket.socket(family, socktype, proto)
            connection.settimeout(remaining)
            connection.connect(sockaddr)
            return connection
        except OSError as exc:
            if connection is not None:
                connection.close()
            last_error = exc

    raise ProxyRejected(f"CONNECT target connection failed: {last_error}", 502)


def forward_bytes(destination: socket.socket, data: bytes, deadline: float) -> float | None:
    view = memoryview(data)

    while view:
        timeout = max(0.0, deadline - time.monotonic())
        if timeout == 0.0:
            return None

        _readable, writable, _errors = select.select([], [destination], [], timeout)
        if not writable:
            return None

        try:
            sent = destination.send(view)
        except OSError:
            return None
        if sent <= 0:
            return None

        view = view[sent:]
        deadline = time.monotonic() + TUNNEL_IDLE_TIMEOUT_SECONDS

    return deadline


def tunnel(client: socket.socket, upstream: socket.socket) -> None:
    selector = selectors.DefaultSelector()
    client.setblocking(False)
    upstream.setblocking(False)
    selector.register(client, selectors.EVENT_READ, upstream)
    selector.register(upstream, selectors.EVENT_READ, client)
    deadline = time.monotonic() + TUNNEL_IDLE_TIMEOUT_SECONDS

    try:
        while True:
            timeout = max(0.0, deadline - time.monotonic())
            if timeout == 0.0:
                return

            events = selector.select(timeout)
            if not events:
                return

            for key, _mask in events:
                source = key.fileobj
                destination = key.data
                try:
                    data = source.recv(BUFFER_BYTES)
                except OSError:
                    return
                if not data:
                    return
                next_deadline = forward_bytes(destination, data, deadline)
                if next_deadline is None:
                    return
                deadline = next_deadline
    finally:
        selector.close()


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "https-egress-proxy"
    sys_version = ""

    def do_GET(self) -> None:
        if self.path == "/healthz":
            self.send_response(204)
            self.send_header("connection", "close")
            self.end_headers()
            return

        self.send_error(405, "method not allowed")

    def do_CONNECT(self) -> None:
        """Open an admitted tunnel, mapping only expected policy and I/O failures."""

        try:
            host, port = parse_connect_target(self.path)
            require_allowed_target(host, port)
            upstream = connect_first(resolve_global_addresses(host, port))
        except ProxyRejected as exc:
            self.send_error(exc.status_code, str(exc))
            return

        try:
            self.send_response(200, "Connection established")
            self.end_headers()
            tunnel(self.connection, upstream)
        finally:
            self.close_connection = True
            upstream.close()

    def do_DELETE(self) -> None:
        self.send_error(405, "method not allowed")

    def do_HEAD(self) -> None:
        self.send_error(405, "method not allowed")

    def do_OPTIONS(self) -> None:
        self.send_error(405, "method not allowed")

    def do_PATCH(self) -> None:
        self.send_error(405, "method not allowed")

    def do_POST(self) -> None:
        self.send_error(405, "method not allowed")

    def do_PUT(self) -> None:
        self.send_error(405, "method not allowed")

    def log_message(self, _format: str, *_args: object) -> None:
        return


def main() -> int:
    server = http.server.ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), Handler)
    server.daemon_threads = True
    server.serve_forever()
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(130)
    except Exception as exc:
        print(f"https-egress-proxy: {exc}", file=sys.stderr)
        raise SystemExit(1)
