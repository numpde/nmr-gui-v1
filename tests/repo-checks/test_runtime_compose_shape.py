#!/usr/bin/env python3
"""Admit normalized runtime Compose models prepared by Make.

Make owns each lane's environment and Compose merge. This module gives every
rendered lane an independent test identity and checks cross-file facts only
trustworthy after Compose merging and normalization.
"""

from __future__ import annotations

import json
import os
import unittest
from pathlib import Path
from typing import Any


def load_config(path: Path) -> dict[str, Any]:
    """Load one rendered Compose object, rejecting other JSON roots."""

    with path.open(encoding="utf-8") as handle:
        loaded = json.load(handle)
    if not isinstance(loaded, dict):
        raise AssertionError(f"{path} did not render as a Compose object")
    return loaded


def assert_dev_hardening(dev: dict[str, Any]) -> None:
    if dev.get("user") != "65532:65532":
        raise AssertionError(f"dev must run as 65532:65532: {dev.get('user')!r}")
    env = dev.get("environment", {})
    if env.get("HOME") != "/tmp/npm-home":
        raise AssertionError(f"dev HOME must be /tmp/npm-home: {env.get('HOME')!r}")
    if env.get("NMR_GUI_ADMITTED_REVISION") != "unadmitted":
        raise AssertionError("Vite must not claim an admitted source revision")
    if dev.get("cap_drop") != ["ALL"]:
        raise AssertionError(f"dev cap_drop must be exactly [ALL]: {dev.get('cap_drop')!r}")
    if dev.get("security_opt") != ["no-new-privileges:true"]:
        raise AssertionError(
            "dev security_opt must be exactly [no-new-privileges:true]: "
            f"{dev.get('security_opt')!r}"
        )
    command = dev.get("command")
    if (
        not isinstance(command, list)
        or not command
        or not isinstance(command[-1], str)
        or "exec npm run dev --" not in command[-1]
    ):
        raise AssertionError("dev must replace its shell with Vite")
    expected_tmpfs = [
        "/tmp:size=64m,mode=1777,noexec,nosuid,nodev",
        "/app/node_modules/.vite-temp:size=64m,uid=65532,gid=65532,"
        "mode=0700,noexec,nosuid,nodev",
        "/app/public:size=1m,uid=65532,gid=65532,mode=0700,noexec,nosuid,nodev",
    ]
    if dev.get("tmpfs") != expected_tmpfs:
        raise AssertionError(f"dev tmpfs posture drifted: {dev.get('tmpfs')!r}")


def assert_dev_solo(config: dict[str, Any], expected_published_port: str) -> None:
    dev = config["services"]["dev"]
    assert_dev_hardening(dev)
    ports = dev.get("ports")
    if not isinstance(ports, list) or len(ports) != 1:
        raise AssertionError("dev/solo must publish exactly one loopback port")
    port = ports[0]
    expected_port = {
        "mode": "ingress",
        "host_ip": "127.0.0.1",
        "target": 5177,
        "published": expected_published_port,
        "protocol": "tcp",
    }
    if port != expected_port:
        raise AssertionError(f"dev/solo port drifted: {port!r}")
    if "edge" in dev.get("networks", {}):
        raise AssertionError("dev/solo must not attach to the edge network")
    default_network = config.get("networks", {}).get("default", {})
    owner = default_network.get("labels", {}).get(
        "io.github.numpde.nmr-gui.runtime-working-dir"
    )
    if not isinstance(owner, str) or not owner.endswith("/docker/compose"):
        raise AssertionError("dev/solo default network must identify its checkout owner")
    env = dev.get("environment", {})
    if "NMR_GUI_TOPOLOGY" in env:
        raise AssertionError("dev/solo must not expose an edge topology marker")
    if env.get("NMR_API_ORIGIN_REQUIRE_HTTPS") != "1":
        raise AssertionError("dev/solo must require HTTPS in runtime writer")
    if env.get("NMR_API_ORIGIN") != "https://api.example.test":
        raise AssertionError("dev/solo must use the controlled HTTPS probe API origin")


def assert_external_edge_network(config: dict[str, Any], lane: str) -> None:
    edge = config.get("networks", {}).get("edge", {})
    if edge.get("external") is not True:
        raise AssertionError(f"{lane} edge network must remain externally owned: {edge!r}")


def assert_healthcheck(service: dict[str, Any], expected_test: list[str], lane: str) -> None:
    healthcheck = service.get("healthcheck", {})
    if healthcheck.get("test") != expected_test:
        raise AssertionError(f"{lane} health probe drifted: {healthcheck.get('test')!r}")
    expected_timing = {
        "interval": "2s",
        "timeout": "10s",
        "retries": 30,
        "start_period": "2s",
    }
    actual_timing = {key: healthcheck.get(key) for key in expected_timing}
    if actual_timing != expected_timing:
        raise AssertionError(f"{lane} health timing drifted: {actual_timing!r}")


def assert_vite_edge(config: dict[str, Any], topology: str) -> None:
    dev = config["services"]["dev"]
    assert_dev_hardening(dev)
    if "restart" in dev:
        raise AssertionError(f"{topology} must remain operator-started")
    if "ports" in dev:
        raise AssertionError(f"{topology} must not publish host ports")
    networks = dev.get("networks", {})
    aliases = networks.get("edge", {}).get("aliases", [])
    expected_alias = f"nmr-gui-{topology}"
    if aliases != [expected_alias]:
        raise AssertionError(f"{topology} edge aliases drifted: {aliases!r}")
    assert_external_edge_network(config, topology)
    edge = config.get("networks", {}).get("edge", {})
    if edge.get("name") != "nmr_gui_edge_probe":
        raise AssertionError(f"edge network name drifted: {edge!r}")
    env = dev.get("environment", {})
    if env.get("NMR_GUI_TOPOLOGY") != topology:
        raise AssertionError(f"{topology} must expose its exact GUI topology marker")
    if env.get("NMR_API_ORIGIN_REQUIRE_HTTPS") != "1":
        raise AssertionError(f"{topology} must require HTTPS in runtime writer")
    if env.get("NMR_API_ORIGIN") != "https://api.example.test":
        raise AssertionError(f"{topology} must use the controlled probe API origin")
    assert_healthcheck(
        dev,
        ["CMD", "/runtime/check-gui-health.sh", topology],
        topology,
    )


def assert_web_edge(config: dict[str, Any]) -> None:
    web = config["services"]["web"]
    if web.get("restart") != "unless-stopped":
        raise AssertionError("web/up must restart unless explicitly stopped")
    expected_logging = {
        "driver": "json-file",
        "options": {"max-file": "5", "max-size": "10m"},
    }
    if web.get("logging") != expected_logging:
        raise AssertionError(f"web/up logging posture drifted: {web.get('logging')!r}")
    if "ports" in web:
        raise AssertionError("web/up must not publish host ports")
    networks = web.get("networks", {})
    aliases = networks.get("edge", {}).get("aliases", [])
    if "nmr-gui-web" not in aliases:
        raise AssertionError("web/up must attach edge alias nmr-gui-web")
    assert_external_edge_network(config, "web/up")
    edge = config.get("networks", {}).get("edge", {})
    if edge.get("name") != "nmr_gui_edge_probe":
        raise AssertionError(f"web edge network name drifted: {edge!r}")
    env = web.get("environment", {})
    if env.get("NMR_API_ORIGIN") != "https://api.example.test":
        raise AssertionError("web/up must use the controlled probe API origin")
    assert_healthcheck(
        web,
        ["CMD", "/runtime/check-gui-health.sh", "web"],
        "web/up",
    )


def assert_prod_shaped(config: dict[str, Any]) -> None:
    """Require an isolated, read-only browser/web pair with no capabilities."""

    web = config["services"]["web"]
    browser = config["services"]["browser-tests"]
    if web.get("network_mode") != "none":
        raise AssertionError("production-shaped web must have no external network")
    if browser.get("network_mode") != "service:web":
        raise AssertionError("browser probe must share only the web network namespace")
    for name, service in (("web", web), ("browser probe", browser)):
        if "ports" in service:
            raise AssertionError(f"production-shaped {name} must not publish host ports")
        if service.get("read_only") is not True:
            raise AssertionError(f"production-shaped {name} must be read-only")
        if service.get("cap_drop") != ["ALL"]:
            raise AssertionError(f"production-shaped {name} must drop all capabilities")
        if service.get("security_opt") != ["no-new-privileges:true"]:
            raise AssertionError(
                f"production-shaped {name} must prevent privilege escalation"
            )


class RuntimeComposeShapeTests(unittest.TestCase):
    """Report drift against the runtime lane that produced it."""

    @classmethod
    def setUpClass(cls) -> None:
        fixture_dir = os.environ.get("NMR_GUI_RENDERED_COMPOSE_DIR")
        if fixture_dir is None:
            raise RuntimeError(
                "runtime/compose/check must set NMR_GUI_RENDERED_COMPOSE_DIR"
            )
        cls.fixture_dir = Path(fixture_dir)

    def config(self, name: str) -> dict[str, Any]:
        return load_config(self.fixture_dir / f"{name}.json")

    def test_dev_solo_default(self) -> None:
        assert_dev_solo(self.config("dev-solo-default"), "5177")

    def test_dev_solo_override(self) -> None:
        assert_dev_solo(self.config("dev-solo-override"), "55177")

    def test_dev_local(self) -> None:
        assert_vite_edge(self.config("dev-local"), "dev-local")

    def test_dev(self) -> None:
        assert_vite_edge(self.config("dev"), "dev")

    def test_web(self) -> None:
        assert_web_edge(self.config("web"))

    def test_production_shaped_browser_lane(self) -> None:
        assert_prod_shaped(self.config("prod-shaped"))


if __name__ == "__main__":
    unittest.main()
