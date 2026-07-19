#!/usr/bin/env python3
"""Run one command under a lock shared by host entrypoints in one network namespace.

Docker context definitions are external configuration and must remain stable for
the admitted command's lifetime; the selected context name is pinned across exec.
"""

from __future__ import annotations

import errno
import math
import os
from pathlib import Path
import socket
import stat
import subprocess
import sys
import time
from urllib.parse import urlsplit


LOCK_FAMILIES = frozenset({
    "api-contract-update",
    "dev-runtime",
    "dev-solo-runtime",
    "npm-deps",
    "web-image",
    "web-runtime",
})
MAX_TIMEOUT_SECONDS = 3600.0
REDIRECT_ENVIRONMENT = (
    "DOCKER_HOST",
    "DOCKER_TLS",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
)


class AdmissionError(Exception):
    """A caller or host fact cannot safely enter the shared lock boundary."""


def main(argv: list[str]) -> int:
    try:
        family, timeout, command = parse_arguments(argv)
        context = require_local_docker_socket()
        lock_socket = acquire_lock(timeout, family)
        os.set_inheritable(lock_socket.fileno(), True)
        os.environ["DOCKER_CONTEXT"] = context
        os.execvp(command[0], command)
    except AdmissionError as error:
        print(error, file=sys.stderr)
        return 2
    except OSError as error:
        print(f"Local Docker lock operation failed: {error}.", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("Waiting for the shared local Docker lock was cancelled.", file=sys.stderr)
        return 130
    return 2


def parse_arguments(argv: list[str]) -> tuple[str, float | None, list[str]]:
    if not argv or argv[0] not in LOCK_FAMILIES:
        supported = ", ".join(sorted(LOCK_FAMILIES))
        raise AdmissionError(f"Docker lock family must be one of: {supported}.")
    family = argv[0]
    index = 1
    timeout: float | None = None
    if index < len(argv) and argv[index] == "--timeout":
        if index + 1 >= len(argv):
            raise AdmissionError("Docker lock --timeout requires seconds.")
        try:
            timeout = float(argv[index + 1])
        except ValueError as error:
            raise AdmissionError("Docker lock timeout must be a number of seconds.") from error
        if (
            not math.isfinite(timeout)
            or timeout <= 0
            or timeout > MAX_TIMEOUT_SECONDS
        ):
            raise AdmissionError(
                f"Docker lock timeout must be greater than zero and at most {MAX_TIMEOUT_SECONDS:g} seconds."
            )
        index += 2
    if index >= len(argv) or argv[index] != "--" or index + 1 >= len(argv):
        raise AdmissionError("Docker lock command must follow '--'.")
    return family, timeout, argv[index + 1 :]


def require_local_docker_socket() -> str:
    redirected = [name for name in REDIRECT_ENVIRONMENT if os.environ.get(name)]
    if redirected:
        raise AdmissionError(
            "Local Docker locking rejects endpoint or TLS environment redirects: "
            + ", ".join(redirected)
            + "."
        )
    context = run_docker_context_command(["context", "show"])
    if context == "":
        raise AdmissionError("Docker did not identify one selected context.")
    endpoint = run_docker_context_command([
        "context",
        "inspect",
        context,
        "--format",
        '{{(index .Endpoints "docker").Host}}',
    ])
    parsed = urlsplit(endpoint)
    if (
        parsed.scheme != "unix"
        or parsed.netloc != ""
        or not parsed.path.startswith("/")
        or parsed.query != ""
        or parsed.fragment != ""
    ):
        raise AdmissionError(
            f"Docker context '{context}' must use one local Unix socket endpoint."
        )
    socket_path = Path(parsed.path)
    try:
        socket_stat = socket_path.stat()
    except OSError as error:
        raise AdmissionError(
            f"Docker context '{context}' Unix socket is unavailable: {socket_path}."
        ) from error
    if not stat.S_ISSOCK(socket_stat.st_mode):
        raise AdmissionError(
            f"Docker context '{context}' endpoint is not a Unix socket: {socket_path}."
        )
    return context


def run_docker_context_command(arguments: list[str]) -> str:
    try:
        result = subprocess.run(
            ["docker", *arguments],
            check=False,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
    except OSError as error:
        raise AdmissionError("Docker context inspection could not be started.") from error
    if result.returncode != 0:
        raise AdmissionError("Docker context inspection failed.")
    output = result.stdout
    if output.endswith("\n"):
        output = output[:-1]
        if output.endswith("\r"):
            output = output[:-1]
    if "\n" in output or "\r" in output:
        raise AdmissionError("Docker context inspection returned ambiguous output.")
    return output


def acquire_lock(timeout: float | None, family: str) -> socket.socket:
    if not sys.platform.startswith("linux"):
        raise AdmissionError(
            "Shared local Docker locking requires a Linux host network namespace."
        )
    deadline = None if timeout is None else time.monotonic() + timeout
    while True:
        lock_socket = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        try:
            lock_socket.bind(f"\0nmr-gui-v1-docker-lock/{family}")
            return lock_socket
        except OSError as error:
            lock_socket.close()
            if error.errno != errno.EADDRINUSE:
                raise
        if deadline is not None and deadline - time.monotonic() <= 0:
            raise AdmissionError(
                f"Timed out waiting for the shared local Docker '{family}' lock."
            )
        delay = 0.05 if deadline is None else min(0.05, deadline - time.monotonic())
        time.sleep(max(0, delay))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
