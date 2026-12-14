#!/usr/bin/env python3
"""Pin one local Docker endpoint and optionally serialize an operation on it.

A Docker context selects the endpoint only at the outer boundary. Descendants
receive its canonical Unix socket through ``DOCKER_HOST`` so later context edits
cannot move an admitted operation to a daemon whose lock it does not hold.
"""

from __future__ import annotations

import errno
import hashlib
import math
import os
from pathlib import Path
import socket
import stat
import string
import subprocess
import sys
import time
from urllib.parse import urlsplit


ENDPOINT_LOCK_FAMILIES = frozenset(
    {
        "dev-local-runtime",
        "dev-runtime",
        "dev-solo-runtime",
        "npm-deps",
        "web-image",
        "web-runtime",
    }
)

HOST_LOCK_FAMILIES = frozenset({"npm-deps-worktree"})
LOCK_FAMILIES = ENDPOINT_LOCK_FAMILIES | HOST_LOCK_FAMILIES
MAX_TIMEOUT_SECONDS = 3600.0
CONTEXT_NAME_CHARACTERS = frozenset(string.ascii_letters + string.digits + "_.-")

TLS_ENVIRONMENT = (
    "DOCKER_TLS",
    "DOCKER_TLS_VERIFY",
    "DOCKER_CERT_PATH",
)


class AdmissionError(Exception):
    """A caller or host fact cannot safely enter the shared lock boundary."""


def main(argv: list[str]) -> int:
    try:
        (context, family, timeout, command) = parse_arguments(argv)
        endpoint_identity = require_local_docker_socket(context)
        endpoint_id = hashlib.sha256(os.fsencode(endpoint_identity)).hexdigest()
        inherited_endpoint_id = os.environ.get("NMR_GUI_DOCKER_ENDPOINT_ID")

        if inherited_endpoint_id not in (None, endpoint_id):
            raise AdmissionError("Selected local Docker endpoint changed during the admitted operation.")

        if family is not None:
            lock_socket = acquire_lock(
                timeout,
                family,
                endpoint_id if family in ENDPOINT_LOCK_FAMILIES else None,
            )

            os.set_inheritable(lock_socket.fileno(), True)

        selected_name = context or os.environ.get("DOCKER_CONTEXT")

        if (inherited_endpoint_id is None) and selected_name:
            os.environ["NMR_GUI_DOCKER_CONTEXT_NAME"] = selected_name

        os.environ.pop("DOCKER_CONTEXT", None)

        for name in TLS_ENVIRONMENT:
            os.environ.pop(name, None)

        os.environ["DOCKER_HOST"] = f"unix://{endpoint_identity}"
        os.environ["NMR_GUI_DOCKER_ENDPOINT_ID"] = endpoint_id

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


def parse_arguments(
    argv: list[str],
) -> tuple[str | None, str | None, float | None, list[str]]:
    context: str | None = None

    if argv and (argv[0] == "--context"):
        if (len(argv) < 2) or not is_simple_context_name(argv[1]):
            raise AdmissionError("Docker context selector must be a nonempty simple context name.")

        context = argv[1]
        argv = argv[2:]

    if argv and (argv[0] == "--admit-endpoint"):
        if (len(argv) < 3) or (argv[1] != "--"):
            raise AdmissionError("Docker endpoint admission command must follow '--'.")

        return (context, None, None, argv[2:])

    if (not argv) or (argv[0] not in LOCK_FAMILIES):
        supported = ", ".join(sorted(LOCK_FAMILIES))

        raise AdmissionError(f"Docker lock family must be one of: {supported}.")

    family = argv[0]
    index = 1
    timeout: float | None = None

    if (index < len(argv)) and (argv[index] == "--timeout"):
        if (index + 1) >= len(argv):
            raise AdmissionError("Docker lock --timeout requires seconds.")

        try:
            timeout = float(argv[index + 1])
        except ValueError as error:
            raise AdmissionError("Docker lock timeout must be a number of seconds.") from error

        if not math.isfinite(timeout) or (timeout <= 0) or (timeout > MAX_TIMEOUT_SECONDS):
            raise AdmissionError(f"Docker lock timeout must be greater than zero and at most {MAX_TIMEOUT_SECONDS:g} seconds.")

        index += 2

    if (index >= len(argv)) or (argv[index] != "--") or ((index + 1) >= len(argv)):
        raise AdmissionError("Docker lock command must follow '--'.")

    return (context, family, timeout, argv[index + 1 :])


def is_simple_context_name(value: str) -> bool:
    return (
        bool(value) and
        (value[0] in (string.ascii_letters + string.digits)) and
        all(
            (character in CONTEXT_NAME_CHARACTERS)
            for character in value
        )
    )


def require_local_docker_socket(context: str | None) -> str:
    inherited_endpoint_id = os.environ.get("NMR_GUI_DOCKER_ENDPOINT_ID")

    if inherited_endpoint_id is not None:
        # A nested --context repeats coordinator input; it cannot supersede the
        # socket already admitted by the outer boundary.
        redirected = [name for name in ("DOCKER_CONTEXT", *TLS_ENVIRONMENT) if os.environ.get(name)]

        if redirected:
            raise AdmissionError("Pinned Docker endpoint rejects context or TLS redirects: " + ", ".join(redirected) + ".")

        endpoint = os.environ.get("DOCKER_HOST", "")

        if endpoint == "":
            raise AdmissionError("Pinned Docker endpoint is missing DOCKER_HOST.")

        return canonical_local_docker_socket(endpoint, "Pinned Docker endpoint")

    redirected = [name for name in ("DOCKER_HOST", *TLS_ENVIRONMENT) if os.environ.get(name)]

    if redirected:
        raise AdmissionError("Local Docker locking rejects endpoint or TLS environment redirects: " + ", ".join(redirected) + ".")

    ambient_context = os.environ.get("DOCKER_CONTEXT")

    if (context is not None) and (ambient_context not in (None, "", context)):
        raise AdmissionError("DOCKER_CONTEXT conflicts with the selected Docker context.")

    if context is None:
        context = ambient_context

    if not context:
        raise AdmissionError("Select a local Docker context explicitly: pass DOCKER_CONTEXT=<name> or --context <name>.")

    endpoint = inspect_docker_context(context)

    return canonical_local_docker_socket(endpoint, f"Docker context '{context}'")


def canonical_local_docker_socket(endpoint: str, source: str) -> str:
    parsed = urlsplit(endpoint)

    if (
        (parsed.scheme != "unix") or
        (parsed.netloc != "") or
        not parsed.path.startswith("/") or
        (parsed.query != "") or
        (parsed.fragment != "")
    ):
        raise AdmissionError(f"{source} must use one local Unix socket endpoint.")

    socket_path = Path(parsed.path)

    try:
        canonical_socket_path = socket_path.resolve(strict=True)
        socket_stat = canonical_socket_path.stat()
    except OSError as error:
        raise AdmissionError(f"{source} Unix socket is unavailable: {socket_path}.") from error

    if not stat.S_ISSOCK(socket_stat.st_mode):
        raise AdmissionError(f"{source} endpoint is not a Unix socket: {socket_path}.")

    return str(canonical_socket_path)


def inspect_docker_context(context_name: str) -> str:
    try:
        inspection = subprocess.run(
            [
                "docker",
                "context",
                "inspect",
                context_name,
                "--format",
                '{{(index .Endpoints "docker").Host}}',
            ],
            check=False,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
    except OSError as inspection_error:
        raise AdmissionError(f"Cannot inspect Docker context {context_name}: {inspection_error}") from inspection_error

    if inspection.returncode != 0:
        failure_details = inspection.stderr.strip() or f"Docker exited with status {inspection.returncode}"

        raise AdmissionError(f"Cannot inspect Docker context {context_name}: {failure_details}")

    output = inspection.stdout

    if output.endswith("\n"):
        output = output[:-1]

        if output.endswith("\r"):
            output = output[:-1]

    if ("\n" in output) or ("\r" in output):
        raise AdmissionError(f"Docker context {context_name} returned ambiguous endpoint output.")

    return output


def acquire_lock(timeout: float | None, family: str, endpoint_id: str | None) -> socket.socket:
    if not sys.platform.startswith("linux"):
        raise AdmissionError("Shared local Docker locking requires a Linux host network namespace.")

    deadline = None if timeout is None else time.monotonic() + timeout

    while True:
        lock_socket = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)

        try:
            suffix = "" if endpoint_id is None else f"/{endpoint_id}"

            lock_socket.bind(f"\0nmr-gui-v1/{family}{suffix}")

            return lock_socket
        except OSError as error:
            lock_socket.close()

            if error.errno != errno.EADDRINUSE:
                raise

        if (deadline is not None) and ((deadline - time.monotonic()) <= 0):
            raise AdmissionError(
                f"Timed out waiting for the shared local Docker '{family}' lock. "
                f"The current owner is still running; interrupt or stop that owner before retrying."
            )

        delay = 0.05 if deadline is None else min(0.05, deadline - time.monotonic())

        time.sleep(max(0, delay))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
