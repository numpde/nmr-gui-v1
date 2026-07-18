#!/usr/bin/env python3
"""Validate GUI integration admission, ownership, and observed runtime state."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, NoReturn


PROJECT_LABEL = "com.docker.compose.project"
SERVICE_LABEL = "com.docker.compose.service"
WORKING_DIR_LABEL = "com.docker.compose.project.working_dir"
RESOURCE_OWNER_LABEL = "io.github.numpde.nmr-gui.runtime-working-dir"
CONFIG_HASH_LABEL = "com.docker.compose.config-hash"


class ContractFailure(Exception):
    def __init__(self, message: str, exit_code: int) -> None:
        super().__init__(message)
        self.exit_code = exit_code


def invalid(message: str) -> NoReturn:
    raise ContractFailure(message, 2)


def drift(message: str) -> NoReturn:
    raise ContractFailure(message, 1)


def load_json(path: str) -> Any:
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        invalid(f"Cannot read valid JSON from {path}: {exc}")


def require_mapping(value: Any, description: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        invalid(f"{description} must be a JSON object.")
    return value


def require_inspections(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        invalid("Docker inspection must be a JSON array.")
    inspections: list[dict[str, Any]] = []
    for index, item in enumerate(value):
        inspections.append(require_mapping(item, f"Docker inspection item {index}"))
    return inspections


def labels_of(inspection: dict[str, Any]) -> dict[str, str]:
    """Return labels from a container or another Docker project resource."""

    config = inspection.get("Config")
    labels_value = (
        require_mapping(config, "container Config").get("Labels")
        if config is not None
        else inspection.get("Labels")
    )
    labels = require_mapping(labels_value, "Docker resource labels")
    validated: dict[str, str] = {}
    for key, value in labels.items():
        if not isinstance(key, str) or not isinstance(value, str):
            invalid("Container labels must be strings.")
        validated[key] = value
    return validated


def resource_name(inspection: dict[str, Any]) -> str:
    name = inspection.get("Name")
    if not isinstance(name, str) or not name:
        invalid("Inspected Docker resource has no valid Name.")
    return name.removeprefix("/")


def assert_ownership(
    inspections: list[dict[str, Any]], expected_project: str, expected_working_dir: str
) -> None:
    for inspection in inspections:
        labels = labels_of(inspection)
        name = resource_name(inspection)
        if labels.get(PROJECT_LABEL) != expected_project:
            invalid(f"Container {name} does not belong to Compose project {expected_project}.")
        owner = labels.get(WORKING_DIR_LABEL) or labels.get(RESOURCE_OWNER_LABEL)
        if owner != expected_working_dir:
            invalid(
                f"Compose project {expected_project} is owned by {owner or 'an unknown checkout'}, "
                f"not {expected_working_dir}."
            )


def desired_service(
    config: dict[str, Any], expected_project: str, expected_service: str
) -> dict[str, Any]:
    if config.get("name") != expected_project:
        invalid(f"Rendered Compose project must be {expected_project}.")
    services = require_mapping(config.get("services"), "rendered Compose services")
    if set(services) != {expected_service}:
        invalid(f"Rendered Compose must contain only service {expected_service}.")
    return require_mapping(services[expected_service], f"service {expected_service}")


def assert_desired_handoff(
    config: dict[str, Any],
    *,
    project: str,
    service_name: str,
    topology: str,
    origin: str,
    network: str,
    alias: str,
) -> dict[str, Any]:
    expected_service = "web" if topology == "web" else "dev"
    if service_name != expected_service:
        invalid(
            f"Topology {topology} requires Compose service {expected_service}, "
            f"not {service_name}."
        )
    service = desired_service(config, project, service_name)
    environment = require_mapping(service.get("environment"), "service environment")
    if environment.get("NMR_API_ORIGIN") != origin:
        invalid("Rendered NMR_API_ORIGIN does not match the coordinator handoff.")
    expected_marker = topology if service_name == "dev" else None
    if environment.get("NMR_GUI_TOPOLOGY") != expected_marker:
        invalid("Rendered GUI topology marker does not match the selected integration lane.")
    if "ports" in service:
        invalid("Coordinated GUI services must not publish host ports.")
    healthcheck = require_mapping(service.get("healthcheck"), "service healthcheck")
    test = healthcheck.get("test")
    if (
        not isinstance(test, list)
        or len(test) < 2
        or test[0] not in {"CMD", "CMD-SHELL"}
        or not all(isinstance(item, str) and item for item in test)
    ):
        invalid("Coordinated GUI service must own an executable healthcheck.")

    networks = require_mapping(config.get("networks"), "rendered Compose networks")
    if set(networks) != {"edge"}:
        invalid("Rendered Compose must declare only its edge network.")
    edge = require_mapping(networks["edge"], "rendered edge network")
    if edge.get("external") is not True or edge.get("name") != network:
        invalid("Rendered edge network does not match the external network handoff.")

    service_networks = require_mapping(service.get("networks"), "service networks")
    if set(service_networks) != {"edge"}:
        invalid("Coordinated GUI service must attach only to the edge network.")
    edge_attachment = require_mapping(service_networks["edge"], "service edge attachment")
    aliases = edge_attachment.get("aliases")
    if aliases != [alias]:
        invalid(f"Service edge aliases must be exactly [{alias!r}].")
    return service


def assert_admission(args: argparse.Namespace) -> None:
    config = require_mapping(load_json(args.config), "rendered Compose config")
    assert_desired_handoff(
        config,
        project=args.project,
        service_name=args.service,
        topology=args.topology,
        origin=args.origin,
        network=args.network,
        alias=args.alias,
    )


def env_value(inspection: dict[str, Any], key: str) -> str | None:
    config = require_mapping(inspection.get("Config"), "container Config")
    environment = config.get("Env")
    if environment is None:
        return None
    if not isinstance(environment, list) or not all(isinstance(item, str) for item in environment):
        invalid("Container Config.Env must be a string array.")
    prefix = f"{key}="
    matches = [item[len(prefix) :] for item in environment if item.startswith(prefix)]
    if len(matches) > 1:
        invalid(f"Container environment repeats {key}.")
    return matches[0] if matches else None


def assert_status(args: argparse.Namespace) -> None:
    if not args.receipt_label or not args.receipt_value:
        invalid("Runtime receipt label and value must be nonempty.")

    config = require_mapping(load_json(args.config), "rendered Compose config")
    assert_desired_handoff(
        config,
        project=args.project,
        service_name=args.service,
        topology=args.topology,
        origin=args.origin,
        network=args.network,
        alias=args.alias,
    )

    inspections = require_inspections(load_json(args.inspect))
    assert_ownership(inspections, args.project, args.working_dir)
    if len(inspections) != 1:
        drift(
            f"Compose project {args.project} has {len(inspections)} containers; expected one."
        )

    inspection = inspections[0]
    name = resource_name(inspection)
    labels = labels_of(inspection)
    if labels.get(SERVICE_LABEL) != args.service:
        drift(f"Active container {name} is not service {args.service}.")
    if labels.get(CONFIG_HASH_LABEL) != args.service_hash:
        drift(f"Service {args.service} does not match the desired Compose configuration.")
    if env_value(inspection, "NMR_API_ORIGIN") != args.origin:
        drift(f"Service {args.service} does not use the handed API origin.")
    expected_marker = args.topology if args.service == "dev" else None
    if env_value(inspection, "NMR_GUI_TOPOLOGY") != expected_marker:
        drift(f"Service {args.service} does not expose its selected GUI topology marker.")

    network_settings = require_mapping(inspection.get("NetworkSettings"), "container NetworkSettings")
    actual_networks = require_mapping(network_settings.get("Networks"), "container networks")
    if set(actual_networks) != {args.network}:
        drift(f"Service {args.service} is not attached only to network {args.network}.")
    actual_attachment = require_mapping(actual_networks[args.network], "container edge attachment")
    actual_aliases = actual_attachment.get("Aliases")
    if not isinstance(actual_aliases, list) or not all(
        isinstance(alias, str) for alias in actual_aliases
    ):
        invalid("Container network aliases must be a string array.")
    if args.alias not in actual_aliases:
        drift(f"Service {args.service} lacks edge alias {args.alias}.")

    state = require_mapping(inspection.get("State"), "container State")
    status = state.get("Status")
    if not isinstance(status, str):
        invalid("Container State.Status must be a string.")
    if status != "running":
        drift(f"Service {args.service} is {status}, not running.")
    health_value = state.get("Health")
    if health_value is None:
        drift(f"Service {args.service} has no health status.")
    health = require_mapping(health_value, "container State.Health")
    health_status = health.get("Status")
    if not isinstance(health_status, str):
        invalid("Container State.Health.Status must be a string.")
    if health_status != "healthy":
        drift(f"Service {args.service} is not healthy: {health_status}.")

    if labels.get(args.receipt_label) != args.receipt_value:
        drift(f"Service {args.service} does not carry the required runtime receipt.")


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser()
    subparsers = result.add_subparsers(dest="command", required=True)

    admission = subparsers.add_parser("admit")
    admission.add_argument("--config", required=True)
    admission.add_argument("--project", required=True)
    admission.add_argument("--service", required=True)
    admission.add_argument("--topology", choices=("dev-local", "dev", "web"), required=True)
    admission.add_argument("--origin", required=True)
    admission.add_argument("--network", required=True)
    admission.add_argument("--alias", required=True)

    ownership = subparsers.add_parser("ownership")
    ownership.add_argument("--inspect", action="append", required=True)
    ownership.add_argument("--project", required=True)
    ownership.add_argument("--working-dir", required=True)

    status = subparsers.add_parser("status")
    status.add_argument("--config", required=True)
    status.add_argument("--inspect", required=True)
    status.add_argument("--project", required=True)
    status.add_argument("--service", required=True)
    status.add_argument("--topology", choices=("dev-local", "dev", "web"), required=True)
    status.add_argument("--service-hash", required=True)
    status.add_argument("--origin", required=True)
    status.add_argument("--network", required=True)
    status.add_argument("--alias", required=True)
    status.add_argument("--working-dir", required=True)
    status.add_argument("--receipt-label", required=True)
    status.add_argument("--receipt-value", required=True)
    return result


def main() -> int:
    args = parser().parse_args()
    try:
        if args.command == "admit":
            assert_admission(args)
        elif args.command == "ownership":
            inspections = [
                inspection
                for path in args.inspect
                for inspection in require_inspections(load_json(path))
            ]
            assert_ownership(inspections, args.project, args.working_dir)
        else:
            assert_status(args)
    except ContractFailure as exc:
        print(str(exc), file=sys.stderr)
        return exc.exit_code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
