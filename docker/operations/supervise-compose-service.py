#!/usr/bin/env python3
"""Follow one Compose service generation and finalize its owning project."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time


CONTAINER_ID_RE = re.compile(r"[0-9a-f]{64}\Z")
CONTAINER_STATE_RE = re.compile(r"(true|false) ([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])\Z")
ENDPOINT_ID_RE = re.compile(r"[0-9a-f]{64}\Z")
BOOT_ID_RE = re.compile(r"[0-9a-f-]{36}\Z")


@dataclass(frozen=True)
class StopRequest:
    path: Path
    requester_pid: int
    requester_started: int
    boot_id: str
    endpoint_id: str
    requested_container: str


class SupervisionError(Exception):
    """The selected service generation cannot be supervised truthfully."""


class SupervisionSignal(Exception):
    """The foreground supervisor received an operator termination signal."""

    def __init__(self, status: int) -> None:
        self.status = status


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[0] == "--process-identity":
        try:
            pid = int(argv[1])
            print(f"{pid} {process_started(pid)} {boot_id()}")
            return 0
        except (ValueError, SupervisionError) as error:
            print(error, file=sys.stderr)
            return 2
    if len(argv) == 2 and argv[0] == "--require-no-live-stop":
        try:
            require_no_live_stop(Path(argv[1]), endpoint_id())
            return 0
        except SupervisionError as error:
            print(error, file=sys.stderr)
            return 2
    try:
        service, stop_request_dir, down_target, compose = parse_arguments(argv)
    except SupervisionError as error:
        print(error, file=sys.stderr)
        return 2
    previous_int = signal.signal(signal.SIGINT, raise_supervision_signal)
    previous_term = signal.signal(signal.SIGTERM, raise_supervision_signal)
    try:
        try:
            status = supervise(service, stop_request_dir, compose)
        except SupervisionSignal as error:
            status = error.status
        except SupervisionError as error:
            print(error, file=sys.stderr)
            status = 2
        except KeyboardInterrupt:
            status = 130
    finally:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
    try:
        try:
            cleanup_status = run(
                ["make", "--no-print-directory", down_target], capture=False
            ).returncode
        except SupervisionError as error:
            print(error, file=sys.stderr)
            cleanup_status = 2
    finally:
        signal.signal(signal.SIGINT, previous_int)
        signal.signal(signal.SIGTERM, previous_term)
    return cleanup_status if status == 0 and cleanup_status != 0 else status


def parse_arguments(argv: list[str]) -> tuple[str, Path, str, list[str]]:
    if len(argv) < 7 or argv[0] != "--service" or argv[2] != "--stop-request-dir" or argv[4] != "--down-target":
        raise SupervisionError(
            "Compose supervision requires --service, --stop-request-dir, and --down-target."
        )
    try:
        separator = argv.index("--", 6)
    except ValueError as error:
        raise SupervisionError("Compose supervision command must follow '--'.") from error
    if separator != 6 or separator + 1 == len(argv):
        raise SupervisionError("Compose supervision command must follow '--'.")
    stop_request_dir = Path(argv[3])
    if not stop_request_dir.is_absolute():
        raise SupervisionError("Compose stop-request directory must be absolute.")
    return argv[1], stop_request_dir, argv[5], argv[separator + 1 :]


def supervise(service: str, stop_request_dir: Path, compose: list[str]) -> int:
    selected = run([*compose, "ps", "--all", "--quiet", service])
    if selected.returncode != 0:
        raise SupervisionError("Started Compose service container lookup failed.")
    container_id = selected.stdout.strip()
    if not CONTAINER_ID_RE.fullmatch(container_id):
        raise SupervisionError(
            "Started Compose service did not resolve to exactly one Docker container."
        )
    logs = start_logs(container_id)
    stop_accepted = False
    admitted_endpoint = endpoint_id()
    try:
        while True:
            requests = live_stop_requests(stop_request_dir, admitted_endpoint)
            if requests and not stop_accepted:
                if any(
                    request.requested_container not in ("pending", container_id)
                    for request in requests
                ):
                    raise SupervisionError(
                        "Compose stop request does not name the supervised container."
                    )
                stopped = run(["docker", "stop", container_id])
                if stopped.returncode != 0:
                    raise SupervisionError(
                        "Supervised Docker container stop request failed."
                    )
                stop_accepted = True
            if logs.poll() is not None:
                break
            time.sleep(0.05)
        logs_status = logs.returncode
    finally:
        if logs.poll() is None:
            logs.terminate()
            try:
                logs.wait(timeout=3)
            except subprocess.TimeoutExpired:
                logs.kill()
                logs.wait(timeout=3)
    inspected = run(
        ["docker", "inspect", "--format", "{{.State.Running}} {{.State.ExitCode}}", container_id]
    )
    if inspected.returncode != 0:
        raise SupervisionError("Supervised Docker container state inspection failed.")
    match = CONTAINER_STATE_RE.fullmatch(inspected.stdout.strip())
    if match is None:
        raise SupervisionError("Supervised Docker container returned malformed state.")
    running, exit_code_text = match.groups()
    if stop_accepted:
        return 0
    if running == "false":
        return int(exit_code_text)
    if logs_status != 0:
        return signal_status(logs_status)
    raise SupervisionError("Docker log following ended while the service was still running.")


def signal_status(returncode: int) -> int:
    return 128 - returncode if returncode < 0 else returncode


def raise_supervision_signal(signum: int, _frame: object) -> None:
    raise SupervisionSignal(128 + signum)


def read_stop_request(path: Path) -> StopRequest:
    try:
        fields = path.read_text(encoding="ascii").split()
    except FileNotFoundError:
        raise SupervisionError("Compose stop request disappeared during admission.")
    except (OSError, UnicodeError) as error:
        raise SupervisionError("Compose stop request could not be read safely.") from error
    if (
        len(fields) != 5
        or not fields[0].isdigit()
        or not fields[1].isdigit()
        or BOOT_ID_RE.fullmatch(fields[2]) is None
        or ENDPOINT_ID_RE.fullmatch(fields[3]) is None
    ):
        raise SupervisionError("Compose stop request is malformed.")
    return StopRequest(path, int(fields[0]), int(fields[1]), *fields[2:])


def live_stop_requests(directory: Path, admitted_endpoint: str) -> list[StopRequest]:
    try:
        paths = list(directory.glob("request-*"))
    except OSError as error:
        raise SupervisionError("Compose stop-request directory could not be read.") from error
    live: list[StopRequest] = []
    for path in paths:
        request = read_stop_request(path)
        if not requester_is_alive(
            request.requester_pid, request.requester_started, request.boot_id
        ):
            path.unlink(missing_ok=True)
        elif request.endpoint_id == admitted_endpoint:
            live.append(request)
    return live


def require_no_live_stop(directory: Path, admitted_endpoint: str) -> None:
    if live_stop_requests(directory, admitted_endpoint):
        raise SupervisionError("A live stop request prevents starting this runtime.")


def requester_is_alive(pid: int, expected_started: int, expected_boot_id: str) -> bool:
    try:
        return boot_id() == expected_boot_id and process_started(pid) == expected_started
    except SupervisionError:
        return False


def process_started(pid: int) -> int:
    if pid <= 0:
        raise SupervisionError("Runtime stop requester PID must be positive.")
    try:
        stat_fields = Path(f"/proc/{pid}/stat").read_text(encoding="ascii").rsplit(")", 1)[1].split()
        return int(stat_fields[19])
    except (OSError, UnicodeError, ValueError, IndexError) as error:
        raise SupervisionError("Runtime stop requester identity is unavailable.") from error


def boot_id() -> str:
    try:
        value = Path("/proc/sys/kernel/random/boot_id").read_text(encoding="ascii").strip()
    except (OSError, UnicodeError) as error:
        raise SupervisionError("Linux boot identity is unavailable.") from error
    if BOOT_ID_RE.fullmatch(value) is None:
        raise SupervisionError("Linux boot identity is malformed.")
    return value


def endpoint_id() -> str:
    value = os.environ.get("NMR_GUI_DOCKER_ENDPOINT_ID", "")
    if ENDPOINT_ID_RE.fullmatch(value) is None:
        raise SupervisionError("Admitted Docker endpoint identity is unavailable.")
    return value


def start_logs(container_id: str) -> subprocess.Popen[str]:
    try:
        return subprocess.Popen(["docker", "logs", "--follow", container_id], text=True)
    except OSError as error:
        raise SupervisionError("Compose supervision could not start 'docker'.") from error


def run(
    arguments: list[str], *, capture: bool = True
) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(
            arguments,
            text=True,
            stdout=subprocess.PIPE if capture else None,
            check=False,
        )
    except OSError as error:
        raise SupervisionError(f"Compose supervision could not start '{arguments[0]}'.") from error


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
