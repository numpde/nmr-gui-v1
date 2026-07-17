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
    config = require_mapping(inspection.get("Config"), "container Config")
    labels = require_mapping(config.get("Labels"), "container Config.Labels")
    if not all(isinstance(key, str) and isinstance(value, str) for key, value in labels.items()):
        invalid("Container labels must be strings.")
    return labels  # type: ignore[return-value]


def container_name(inspection: dict[str, Any]) -> str:
    name = inspection.get("Name")
    if not isinstance(name, str) or not name:
        invalid("Inspected container has no valid Name.")
    return name.removeprefix("/")


def assert_ownership(
    inspections: list[dict[str, Any]], expected_project: str, expected_working_dir: str
) -> None:
    for inspection in inspections:
        labels = labels_of(inspection)
        name = container_name(inspection)
        if labels.get(PROJECT_LABEL) != expected_project:
            invalid(f"Container {name} does not belong to Compose project {expected_project}.")
        owner = labels.get(WORKING_DIR_LABEL)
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


def assert_admission(args: argparse.Namespace) -> None:
    config = require_mapping(load_json(args.config), "rendered Compose config")
    service = desired_service(config, args.project, args.service)

    environment = require_mapping(service.get("environment"), "service environment")
    if environment.get("NMR_API_ORIGIN") != args.origin:
        invalid("Rendered NMR_API_ORIGIN does not match the coordinator handoff.")
    if "ports" in service:
        invalid("Coordinated GUI services must not publish host ports.")
    healthcheck = require_mapping(service.get("healthcheck"), "service healthcheck")
    test = healthcheck.get("test")
    if not isinstance(test, list) or not test:
        invalid("Coordinated GUI service must own an executable healthcheck.")

    networks = require_mapping(config.get("networks"), "rendered Compose networks")
    if set(networks) != {"edge"}:
        invalid("Rendered Compose must declare only its edge network.")
    edge = require_mapping(networks["edge"], "rendered edge network")
    if edge.get("external") is not True or edge.get("name") != args.network:
        invalid("Rendered edge network does not match the external network handoff.")

    service_networks = require_mapping(service.get("networks"), "service networks")
    if set(service_networks) != {"edge"}:
        invalid("Coordinated GUI service must attach only to the edge network.")
    edge_attachment = require_mapping(service_networks["edge"], "service edge attachment")
    aliases = edge_attachment.get("aliases")
    if aliases != [args.alias]:
        invalid(f"Service edge aliases must be exactly [{args.alias!r}].")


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


def is_active(inspection: dict[str, Any]) -> bool:
    state = require_mapping(inspection.get("State"), "container State")
    status = state.get("Status")
    if not isinstance(status, str):
        invalid("Container State.Status must be a string.")
    return status not in {"created", "exited", "dead"}


def assert_status(args: argparse.Namespace) -> None:
    if (args.revision is None) != (args.revision_label is None):
        invalid("Revision and revision label must be supplied together.")
    if args.revision is not None and (not args.revision or not args.revision_label):
        invalid("Revision and revision label must be nonempty.")

    config = require_mapping(load_json(args.config), "rendered Compose config")
    service = desired_service(config, args.project, args.service)
    expected_networks = require_mapping(config.get("networks"), "rendered Compose networks")
    edge = require_mapping(expected_networks.get("edge"), "rendered edge network")
    expected_network = edge.get("name")
    if not isinstance(expected_network, str) or not expected_network:
        invalid("Rendered edge network must have a concrete name.")
    attachment = require_mapping(
        require_mapping(service.get("networks"), "service networks").get("edge"),
        "service edge attachment",
    )
    aliases = attachment.get("aliases")
    if not isinstance(aliases, list) or len(aliases) != 1 or not isinstance(aliases[0], str):
        invalid("Rendered service must own exactly one edge alias.")
    expected_alias = aliases[0]

    inspections = require_inspections(load_json(args.inspect))
    assert_ownership(inspections, args.project, args.working_dir)
    active = [inspection for inspection in inspections if is_active(inspection)]
    if not active:
        drift(f"Compose project {args.project} is absent or stopped.")
    if len(active) != 1:
        drift(f"Compose project {args.project} has {len(active)} active containers; expected one.")

    inspection = active[0]
    name = container_name(inspection)
    labels = labels_of(inspection)
    if labels.get(SERVICE_LABEL) != args.service:
        drift(f"Active container {name} is not service {args.service}.")
    if labels.get(CONFIG_HASH_LABEL) != args.service_hash:
        drift(f"Service {args.service} does not match the desired Compose configuration.")
    if env_value(inspection, "NMR_API_ORIGIN") != args.origin:
        drift(f"Service {args.service} does not use the handed API origin.")

    network_settings = require_mapping(inspection.get("NetworkSettings"), "container NetworkSettings")
    actual_networks = require_mapping(network_settings.get("Networks"), "container networks")
    if set(actual_networks) != {expected_network}:
        drift(f"Service {args.service} is not attached only to network {expected_network}.")
    actual_attachment = require_mapping(actual_networks[expected_network], "container edge attachment")
    actual_aliases = actual_attachment.get("Aliases")
    if not isinstance(actual_aliases, list) or expected_alias not in actual_aliases:
        drift(f"Service {args.service} lacks edge alias {expected_alias}.")

    state = require_mapping(inspection.get("State"), "container State")
    if state.get("Status") != "running":
        drift(f"Service {args.service} is {state.get('Status')}, not running.")
    health_value = state.get("Health")
    if health_value is None:
        drift(f"Service {args.service} has no health status.")
    health = require_mapping(health_value, "container State.Health")
    if health.get("Status") != "healthy":
        drift(f"Service {args.service} is not healthy: {health.get('Status')}.")

    if args.revision is not None and labels.get(args.revision_label) != args.revision:
        drift(f"Service {args.service} does not run admitted revision {args.revision}.")


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser()
    subparsers = result.add_subparsers(dest="command", required=True)

    admission = subparsers.add_parser("admit")
    admission.add_argument("--config", required=True)
    admission.add_argument("--project", required=True)
    admission.add_argument("--service", required=True)
    admission.add_argument("--origin", required=True)
    admission.add_argument("--network", required=True)
    admission.add_argument("--alias", required=True)

    ownership = subparsers.add_parser("ownership")
    ownership.add_argument("--inspect", required=True)
    ownership.add_argument("--project", required=True)
    ownership.add_argument("--working-dir", required=True)

    status = subparsers.add_parser("status")
    status.add_argument("--config", required=True)
    status.add_argument("--inspect", required=True)
    status.add_argument("--project", required=True)
    status.add_argument("--service", required=True)
    status.add_argument("--service-hash", required=True)
    status.add_argument("--origin", required=True)
    status.add_argument("--working-dir", required=True)
    status.add_argument("--revision")
    status.add_argument("--revision-label")
    return result


def main() -> int:
    args = parser().parse_args()
    try:
        if args.command == "admit":
            assert_admission(args)
        elif args.command == "ownership":
            inspections = require_inspections(load_json(args.inspect))
            assert_ownership(inspections, args.project, args.working_dir)
        else:
            assert_status(args)
    except ContractFailure as exc:
        print(str(exc), file=sys.stderr)
        return exc.exit_code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
