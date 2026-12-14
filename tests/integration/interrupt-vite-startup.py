"""Interrupt one admitted startup after Vite reaches the fixture's wait."""

import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time


def docker(*docker_arguments: str) -> str:
    return subprocess.check_output(["docker", *docker_arguments], text=True, timeout=10)


def wait_for_group_exit(group_id: int) -> bool:
    deadline = time.monotonic() + 2

    while time.monotonic() < deadline:
        try:
            os.killpg(group_id, 0)
        except ProcessLookupError:
            return True

        time.sleep(0.05)

    return False


def main() -> None:
    (project_name, *startup_command) = sys.argv[1:]
    startup_process = None
    pending_interruption = None

    def interrupt_controller(signal_number: int, _frame: object) -> None:
        nonlocal pending_interruption
        pending_interruption = signal_number

        if startup_process is None:
            return

        if signal_number == signal.SIGINT:
            raise KeyboardInterrupt

        raise SystemExit(128 + signal_number)

    signal.signal(signal.SIGINT, interrupt_controller)
    signal.signal(signal.SIGTERM, interrupt_controller)

    try:
        startup_process = subprocess.Popen(startup_command, start_new_session=True)

        if pending_interruption is not None:
            interrupt_controller(pending_interruption, None)

        deadline = time.monotonic() + 20
        admitted_container_id = None

        while time.monotonic() < deadline:
            if startup_process.poll() is not None:
                raise RuntimeError(f"Startup exited before the wait marker: {startup_process.returncode}")

            candidate_ids = docker(
                "ps",
                "--all",
                "--quiet",
                "--filter",
                f"label=com.docker.compose.project={project_name}"
            )

            dev_ids = []

            for container_id in candidate_ids.split():
                container_inspection = json.loads(docker("inspect", container_id))[0]
                runtime_labels = container_inspection["Config"]["Labels"]

                assert runtime_labels["com.docker.compose.project"] == project_name

                if runtime_labels.get("com.docker.compose.service") != "dev":
                    continue

                assert runtime_labels["com.docker.compose.project.working_dir"] == str(Path.cwd() / "docker/compose")
                dev_ids.append(container_id)

                if "Runtime rehearsal waiting for interruption" in docker("logs", container_id):
                    assert container_inspection["State"]["Running"]
                    admitted_container_id = container_id

            assert len(dev_ids) <= 1, "Startup must publish only one dev service"

            if admitted_container_id:
                break

            time.sleep(0.2)

        if admitted_container_id is None:
            raise RuntimeError("Vite never reached the interrupted-startup wait marker")

        os.killpg(startup_process.pid, signal.SIGTERM)
        exit_code = startup_process.wait(timeout=10)

        assert exit_code != 0, "Interrupted startup must not report success"
        assert wait_for_group_exit(startup_process.pid), "Interrupted startup command group did not retire"
        container_inspection = json.loads(docker("inspect", admitted_container_id))[0]

        assert container_inspection["State"]["Running"], "Cancelling the client must preserve the admitted runtime"
        print(json.dumps({"signal": "TERM", "exit": exit_code, "runtime_retained": True}), flush=True)
    finally:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)

        if startup_process is not None:
            for cleanup_signal in (signal.SIGTERM, signal.SIGKILL):
                try:
                    os.killpg(startup_process.pid, cleanup_signal)
                except ProcessLookupError:
                    break

                try:
                    startup_process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    pass

                if wait_for_group_exit(startup_process.pid):
                    break
            else:
                raise RuntimeError("Could not retire the interrupted startup command group")

            startup_process.wait(timeout=3)


if __name__ == "__main__":
    main()
