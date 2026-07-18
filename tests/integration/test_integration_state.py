from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from typing import cast


ROOT = Path(__file__).resolve().parents[2]
CHECKER = ROOT / "docker/operations/integration_state.py"
PROJECT = "nmr-gui-web"
SERVICE = "web"
ORIGIN = "https://api.example.test"
NETWORK = "nmr-edge"
ALIAS = "nmr-gui-web"
WORKING_DIR = "/checkout"
SERVICE_HASH = "abc123"
RECEIPT_VALUE = "0123456789abcdef"
RECEIPT_LABEL = "io.example.runtime-receipt"
PUBLICATION_LABEL = "io.example.runtime-publication"
PUBLICATION_VALUE = "nmr-gui/web:admitted-checkout-revision"


def desired_config(
    *, service: str = SERVICE, alias: str = ALIAS, topology_marker: str | None = None
) -> dict[str, object]:
    environment = {"NMR_API_ORIGIN": ORIGIN}
    if topology_marker is not None:
        environment["NMR_GUI_TOPOLOGY"] = topology_marker
    return {
        "name": PROJECT,
        "networks": {"edge": {"external": True, "name": NETWORK}},
        "services": {
            service: {
                "environment": environment,
                "healthcheck": {"test": ["CMD", "wget", "http://127.0.0.1:8080/"]},
                "networks": {"edge": {"aliases": [alias]}},
            }
        },
    }


def inspected_container(
    *,
    status: str = "running",
    health: str = "healthy",
    service: str = SERVICE,
    alias: str = ALIAS,
    topology_marker: str | None = None,
) -> dict[str, object]:
    environment = [f"NMR_API_ORIGIN={ORIGIN}"]
    if topology_marker is not None:
        environment.append(f"NMR_GUI_TOPOLOGY={topology_marker}")
    return {
        "Name": f"/{PROJECT}-{service}-1",
        "Config": {
            "Image": PUBLICATION_VALUE,
            "Env": environment,
            "Labels": {
                "com.docker.compose.project": PROJECT,
                "com.docker.compose.service": service,
                "com.docker.compose.project.working_dir": WORKING_DIR,
                "com.docker.compose.config-hash": SERVICE_HASH,
                RECEIPT_LABEL: RECEIPT_VALUE,
                PUBLICATION_LABEL: PUBLICATION_VALUE,
            },
        },
        "NetworkSettings": {"Networks": {NETWORK: {"Aliases": [alias, f"{PROJECT}-{service}-1"]}}},
        "State": {"Status": status, "Health": {"Status": health}},
    }


def inspected_network(*, owner: str = WORKING_DIR) -> dict[str, object]:
    return {
        "Name": f"{PROJECT}_default",
        "Labels": {
            "com.docker.compose.project": PROJECT,
            "io.github.numpde.nmr-gui.runtime-working-dir": owner,
        },
    }


def inspected_volume(*, owner: str = WORKING_DIR) -> dict[str, object]:
    return {
        "Name": f"{PROJECT}_data",
        "Labels": {
            "com.docker.compose.project": PROJECT,
            "io.github.numpde.nmr-gui.runtime-working-dir": owner,
        },
    }


class IntegrationStateTest(unittest.TestCase):
    def run_checker(
        self,
        command: str,
        *,
        config: dict[str, object] | None = None,
        inspect: list[dict[str, object]] | None = None,
        networks: list[dict[str, object]] | None = None,
        volumes: list[dict[str, object]] | None = None,
        extra: tuple[str, ...] = (),
    ) -> subprocess.CompletedProcess[str]:
        with tempfile.TemporaryDirectory() as directory:
            arguments = [sys.executable, str(CHECKER), command]
            if config is not None:
                path = Path(directory) / "config.json"
                path.write_text(json.dumps(config), encoding="utf-8")
                arguments.extend(("--config", str(path)))
            if command in {"ownership", "status"}:
                for option, values in (
                    ("containers", inspect or []),
                    ("networks", networks or []),
                    ("volumes", volumes or []),
                ):
                    path = Path(directory) / f"{option}.json"
                    path.write_text(json.dumps(values), encoding="utf-8")
                    arguments.extend((f"--{option}", str(path)))
            arguments.extend(extra)
            return subprocess.run(arguments, check=False, capture_output=True, text=True)

    def admission_args(
        self, *, service: str = SERVICE, alias: str = ALIAS, topology: str = "web"
    ) -> tuple[str, ...]:
        return (
            "--project",
            PROJECT,
            "--service",
            service,
            "--topology",
            topology,
            "--origin",
            ORIGIN,
            "--network",
            NETWORK,
            "--alias",
            alias,
        )

    def status_args(
        self, *, service: str = SERVICE, alias: str = ALIAS, topology: str = "web"
    ) -> tuple[str, ...]:
        common = (
            "--project",
            PROJECT,
            "--service",
            service,
            "--topology",
            topology,
            "--service-hash",
            SERVICE_HASH,
            "--origin",
            ORIGIN,
            "--network",
            NETWORK,
            "--alias",
            alias,
            "--working-dir",
            WORKING_DIR,
            "--receipt-label",
            RECEIPT_LABEL,
            "--receipt-value",
            RECEIPT_VALUE,
        )
        return common + (
            (
                "--publication-label",
                PUBLICATION_LABEL,
                "--publication-value",
                PUBLICATION_VALUE,
            )
            if topology == "web"
            else ()
        )

    def test_admission_accepts_the_rendered_handoff(self) -> None:
        result = self.run_checker("admit", config=desired_config(), extra=self.admission_args())
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_vite_admission_requires_the_selected_topology_marker(self) -> None:
        for topology in ("dev-local", "dev"):
            alias = f"nmr-gui-{topology}"
            accepted = self.run_checker(
                "admit",
                config=desired_config(
                    service="dev", alias=alias, topology_marker=topology
                ),
                extra=self.admission_args(
                    service="dev", alias=alias, topology=topology
                ),
            )
            self.assertEqual(accepted.returncode, 0, accepted.stderr)

            other_topology = "dev" if topology == "dev-local" else "dev-local"
            for marker in (None, other_topology):
                with self.subTest(topology=topology, marker=marker):
                    rejected = self.run_checker(
                        "admit",
                        config=desired_config(
                            service="dev", alias=alias, topology_marker=marker
                        ),
                        extra=self.admission_args(
                            service="dev", alias=alias, topology=topology
                        ),
                    )
                    self.assertEqual(rejected.returncode, 2)
                    self.assertIn("topology marker", rejected.stderr)

    def test_admission_rejects_a_parallel_network_projection(self) -> None:
        config = desired_config()
        config["networks"] = {
            "edge": {"external": True, "name": NETWORK},
            "default": {"name": "accidental-default"},
        }
        result = self.run_checker("admit", config=config, extra=self.admission_args())
        self.assertEqual(result.returncode, 2)
        self.assertIn("only its edge network", result.stderr)

    def test_admission_rejects_disabled_or_malformed_healthchecks(self) -> None:
        invalid_tests: tuple[object, ...] = (
            ["NONE"],
            ["CMD"],
            ["CMD", ""],
            ["CMD", 7],
            ["unsupported", "probe"],
        )

        for healthcheck_test in invalid_tests:
            with self.subTest(healthcheck_test=healthcheck_test):
                config = desired_config()
                service = cast(dict[str, object], cast(dict[str, object], config["services"])[SERVICE])
                service["healthcheck"] = {"test": healthcheck_test}

                result = self.run_checker("admit", config=config, extra=self.admission_args())

                self.assertEqual(result.returncode, 2)
                self.assertIn("executable healthcheck", result.stderr)

    def test_empty_project_has_no_foreign_owner(self) -> None:
        result = self.run_checker(
            "ownership",
            inspect=[],
            extra=("--project", PROJECT, "--working-dir", WORKING_DIR),
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_foreign_checkout_is_an_invalid_operation(self) -> None:
        inspection = inspected_container()
        inspection["Config"]["Labels"]["com.docker.compose.project.working_dir"] = "/other"  # type: ignore[index]
        result = self.run_checker(
            "ownership",
            inspect=[inspection],
            extra=("--project", PROJECT, "--working-dir", WORKING_DIR),
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("owned by /other", result.stderr)

    def test_container_working_directory_label_is_authoritative(self) -> None:
        inspection = inspected_container()
        labels = inspection["Config"]["Labels"]  # type: ignore[index]
        labels["com.docker.compose.project.working_dir"] = ""  # type: ignore[index]
        labels["io.github.numpde.nmr-gui.runtime-working-dir"] = WORKING_DIR  # type: ignore[index]
        result = self.run_checker(
            "ownership",
            inspect=[inspection],
            extra=("--project", PROJECT, "--working-dir", WORKING_DIR),
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("unknown checkout", result.stderr)

    def test_ownership_covers_project_resources_without_containers(self) -> None:
        accepted = self.run_checker(
            "ownership",
            networks=[inspected_network()],
            extra=("--project", PROJECT, "--working-dir", WORKING_DIR),
        )
        self.assertEqual(accepted.returncode, 0, accepted.stderr)

        rejected = self.run_checker(
            "ownership",
            networks=[inspected_network(owner="/other")],
            extra=("--project", PROJECT, "--working-dir", WORKING_DIR),
        )
        self.assertEqual(rejected.returncode, 2)
        self.assertIn("owned by /other", rejected.stderr)

    def test_ownership_rejects_non_string_docker_labels(self) -> None:
        inspection = inspected_container()
        config = cast(dict[str, object], inspection["Config"])
        labels = cast(dict[str, object], config["Labels"])
        labels["com.docker.compose.project"] = 7

        result = self.run_checker(
            "ownership",
            inspect=[inspection],
            extra=("--project", PROJECT, "--working-dir", WORKING_DIR),
        )

        self.assertEqual(result.returncode, 2)
        self.assertIn("Docker resource labels must be strings", result.stderr)

    def test_status_accepts_one_healthy_desired_container(self) -> None:
        result = self.run_checker(
            "status",
            config=desired_config(),
            inspect=[inspected_container()],
            extra=self.status_args(),
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_status_rejects_foreign_project_resources(self) -> None:
        for resource_kind, resources in (
            ("network", {"networks": [inspected_network(owner="/other")]}),
            ("volume", {"volumes": [inspected_volume(owner="/other")]}),
        ):
            with self.subTest(resource_kind=resource_kind):
                result = self.run_checker(
                    "status",
                    config=desired_config(),
                    inspect=[inspected_container()],
                    extra=self.status_args(),
                    **resources,
                )
                self.assertEqual(result.returncode, 2)
                self.assertIn("owned by /other", result.stderr)

    def test_status_rejects_owned_non_container_residue(self) -> None:
        for resource_kind, resources in (
            ("networks", {"networks": [inspected_network()]}),
            ("volumes", {"volumes": [inspected_volume()]}),
        ):
            with self.subTest(resource_kind=resource_kind):
                result = self.run_checker(
                    "status",
                    config=desired_config(),
                    inspect=[inspected_container()],
                    extra=self.status_args(),
                    **resources,
                )
                self.assertEqual(result.returncode, 1)
                self.assertIn(f"project {resource_kind}", result.stderr)

    def test_vite_status_requires_the_observed_topology_marker(self) -> None:
        for topology in ("dev-local", "dev"):
            alias = f"nmr-gui-{topology}"
            config = desired_config(
                service="dev", alias=alias, topology_marker=topology
            )
            extra = self.status_args(service="dev", alias=alias, topology=topology)
            other_topology = "dev" if topology == "dev-local" else "dev-local"
            for marker in (None, other_topology):
                with self.subTest(topology=topology, marker=marker):
                    result = self.run_checker(
                        "status",
                        config=config,
                        inspect=[
                            inspected_container(
                                service="dev", alias=alias, topology_marker=marker
                            )
                        ],
                        extra=extra,
                    )
                    self.assertEqual(result.returncode, 1)
                    self.assertIn("topology marker", result.stderr)

    def test_status_rejects_an_empty_receipt_contract(self) -> None:
        arguments = list(self.status_args())
        arguments[arguments.index("--receipt-value") + 1] = ""
        result = self.run_checker(
            "status",
            config=desired_config(),
            inspect=[],
            extra=tuple(arguments),
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("receipt label and value must be nonempty", result.stderr)

    def test_status_requires_publication_receipts_only_for_web(self) -> None:
        web_arguments = list(self.status_args())
        publication_index = web_arguments.index("--publication-label")
        for missing in ("label", "value"):
            with self.subTest(missing=missing):
                arguments = web_arguments.copy()
                remove_at = publication_index if missing == "label" else publication_index + 2
                del arguments[remove_at : remove_at + 2]
                result = self.run_checker(
                    "status",
                    config=desired_config(),
                    inspect=[inspected_container()],
                    extra=tuple(arguments),
                )
                self.assertEqual(result.returncode, 2)
                self.assertIn("publication label and value", result.stderr)

        dev_arguments = self.status_args(
            service="dev", alias="nmr-gui-dev", topology="dev"
        ) + (
            "--publication-label",
            PUBLICATION_LABEL,
            "--publication-value",
            PUBLICATION_VALUE,
        )
        result = self.run_checker(
            "status",
            config=desired_config(
                service="dev", alias="nmr-gui-dev", topology_marker="dev"
            ),
            inspect=[
                inspected_container(
                    service="dev", alias="nmr-gui-dev", topology_marker="dev"
                )
            ],
            extra=dev_arguments,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("Only web runtime status", result.stderr)

    def test_status_rejects_rendered_network_handoff_drift(self) -> None:
        config = desired_config()
        config["networks"] = {"edge": {"external": True, "name": "wrong-network"}}
        result = self.run_checker(
            "status",
            config=config,
            inspect=[inspected_container()],
            extra=self.status_args(),
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("network handoff", result.stderr)

    def test_status_rejects_stopped_same_checkout_residue(self) -> None:
        stopped = inspected_container(status="exited", service="old")
        result = self.run_checker(
            "status",
            config=desired_config(),
            inspect=[stopped, inspected_container()],
            extra=self.status_args(),
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("2 containers", result.stderr)

    def test_status_reports_runtime_drift_as_not_ready(self) -> None:
        cases: list[tuple[str, dict[str, object], str]] = []

        unhealthy = inspected_container(health="unhealthy")
        cases.append(("unhealthy", unhealthy, "not healthy"))

        no_health = inspected_container()
        del no_health["State"]["Health"]  # type: ignore[index]
        cases.append(("no health record", no_health, "no health status"))

        stale_hash = deepcopy(inspected_container())
        stale_hash["Config"]["Labels"]["com.docker.compose.config-hash"] = "stale"  # type: ignore[index]
        cases.append(("stale hash", stale_hash, "desired Compose"))

        stale_receipt = deepcopy(inspected_container())
        stale_receipt["Config"]["Labels"][RECEIPT_LABEL] = "older"  # type: ignore[index]
        cases.append(("stale receipt", stale_receipt, "runtime receipt"))

        stale_publication = deepcopy(inspected_container())
        stale_publication["Config"]["Labels"][PUBLICATION_LABEL] = "other"  # type: ignore[index]
        cases.append(("stale publication", stale_publication, "publication receipt"))

        wrong_published_image = deepcopy(inspected_container())
        wrong_published_image["Config"]["Image"] = "nmr-gui/web:other"  # type: ignore[index]
        cases.append(("wrong published image", wrong_published_image, "published admitted image"))

        wrong_origin = deepcopy(inspected_container())
        wrong_origin["Config"]["Env"] = ["NMR_API_ORIGIN=https://other.example.test"]  # type: ignore[index]
        cases.append(("wrong origin", wrong_origin, "handed API origin"))

        wrong_network = deepcopy(inspected_container())
        wrong_network["NetworkSettings"]["Networks"] = {  # type: ignore[index]
            "other": {"Aliases": [ALIAS]}
        }
        cases.append(("wrong network", wrong_network, "attached only"))

        for description, inspection, diagnostic in cases:
            with self.subTest(description):
                result = self.run_checker(
                    "status",
                    config=desired_config(),
                    inspect=[inspection],
                    extra=self.status_args(),
                )
                self.assertEqual(result.returncode, 1)
                self.assertIn(diagnostic, result.stderr)

    def test_status_rejects_malformed_runtime_evidence(self) -> None:
        malformed_aliases = inspected_container()
        malformed_aliases["NetworkSettings"]["Networks"][NETWORK]["Aliases"] = [  # type: ignore[index]
            ALIAS,
            7,
        ]

        malformed_state = inspected_container()
        malformed_state["State"]["Status"] = 7  # type: ignore[index]

        malformed_health = inspected_container()
        malformed_health["State"]["Health"]["Status"] = 7  # type: ignore[index]

        cases = (
            (malformed_aliases, "network aliases must be a string array"),
            (malformed_state, "State.Status must be a string"),
            (malformed_health, "Health.Status must be a string"),
        )
        for inspection, diagnostic in cases:
            with self.subTest(diagnostic=diagnostic):
                result = self.run_checker(
                    "status",
                    config=desired_config(),
                    inspect=[inspection],
                    extra=self.status_args(),
                )
                self.assertEqual(result.returncode, 2)
                self.assertIn(diagnostic, result.stderr)

    def test_status_rejects_an_active_orphan(self) -> None:
        result = self.run_checker(
            "status",
            config=desired_config(),
            inspect=[inspected_container(), inspected_container(service="orphan")],
            extra=self.status_args(),
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("2 containers", result.stderr)


if __name__ == "__main__":
    unittest.main()
