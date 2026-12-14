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


def assert_model_identity(
    config: dict[str, Any],
    *,
    lane: str,
    project: str,
    services: frozenset[str],
) -> None:
    if config.get("name") != project:
        raise AssertionError(f"{lane} Compose project drifted: {config.get('name')!r}")

    rendered_services = config.get("services")

    if not isinstance(rendered_services, dict) or (set(rendered_services) != services):
        actual = set(rendered_services) if isinstance(rendered_services, dict) else rendered_services

        raise AssertionError(f"{lane} services drifted: {actual!r}")


_MODEL_IDENTITIES = {
    "ui-review": ("UI review", "nmr-gui-ui-review", frozenset({"capture", "output-store"})),
    "signed-invitation": (
        "signed invitations",
        "nmr-gui-signed-lifecycle-shape",
        frozenset({"web", "gateway", "browser"}),
    ),
    "signed-job": ("signed Job", "nmr-gui-signed-lifecycle-shape", frozenset({"web", "gateway", "browser"})),
    "signed-upload": ("signed Upload", "nmr-gui-signed-lifecycle-shape", frozenset({"web", "gateway", "browser"})),
    "dev-solo-default": (
        "dev/solo default",
        "nmr-gui-dev-solo",
        frozenset({"dev"}),
    ),
    "dev-solo-override": (
        "dev/solo override",
        "nmr-gui-dev-solo",
        frozenset({"dev"}),
    ),
    "dev-local": ("dev-local", "nmr-gui-dev-local", frozenset({"dev"})),
    "dev": ("dev", "nmr-gui-dev", frozenset({"dev"})),
    "web": ("web", "nmr-gui-web", frozenset({"web"})),
    "production-browser": (
        "production browser",
        "nmr-gui-tests-browser",
        frozenset({"browser-tests", "dev", "web"}),
    ),
    "depiction": (
        "depiction browser",
        "nmr-gui-tests-browser",
        frozenset({"browser-visual", "dev", "web"}),
    ),
    "depiction-update": (
        "depiction reference update",
        "nmr-gui-tests-browser",
        frozenset({"browser-reference-update", "browser-visual", "dev", "web"}),
    ),
}


def assert_review_storage(config: dict[str, Any]) -> None:
    """Require engine-bounded output without writable checkout mounts."""

    for (name, service) in config["services"].items():
        if (service.get("read_only") is not True) or (service.get("network_mode") != "none"):
            raise AssertionError(f"Review {name} must be read-only and networkless")

        if service.get("user") != "65532:65532":
            raise AssertionError(f"Review {name} must use the fixed unprivileged identity")

        if any(((mount.get("type") == "bind") and not mount.get("read_only")) for mount in service.get("volumes", [])):
            raise AssertionError(f"Review {name} must not write through a host bind")

    volume = config.get("volumes", {}).get("capture-output", {})
    options = volume.get("driver_opts", {})

    if (options.get("type") != "tmpfs") or (options.get("device") != "tmpfs"):
        raise AssertionError("Review output must use an engine-bounded tmpfs volume")

    values = dict(option.split("=", 1) for option in options.get("o", "").split(","))
    size = values.get("size", "")

    if (
        not size.endswith("m") or
        (not (0 < int(size[:-1]) <= 48)) or
        (not (0 < int(values.get("nr_inodes", "0")) <= 24))
    ):
        raise AssertionError("Review output exceeds its live byte or inode bound")

    owner = volume.get("labels", {}).get("com.docker.compose.project.working_dir", "")

    if not owner.endswith("/docker/compose"):
        raise AssertionError("Review output must retain checkout ownership for automatic retirement")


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
        raise AssertionError(f"dev security_opt must be exactly [no-new-privileges:true]: {dev.get('security_opt')!r}")

    command = dev.get("command")

    if (
        not isinstance(command, list) or
        (not command) or
        not isinstance(command[-1], str) or
        ("exec npm run dev --" not in command[-1])
    ):
        raise AssertionError("dev must replace its shell with Vite")

    expected_tmpfs = [
        "/tmp:size=64m,mode=1777,noexec,nosuid,nodev",
        "/app/node_modules/.vite-temp:size=64m,uid=65532,gid=65532,mode=0700,noexec,nosuid,nodev",
        "/app/public:size=1m,uid=65532,gid=65532,mode=0700,noexec,nosuid,nodev",
    ]

    if dev.get("tmpfs") != expected_tmpfs:
        raise AssertionError(f"dev tmpfs posture drifted: {dev.get('tmpfs')!r}")


def assert_dev_solo(config: dict[str, Any], expected_published_port: str) -> None:
    dev = config["services"]["dev"]

    assert_dev_hardening(dev)
    ports = dev.get("ports")

    if not isinstance(ports, list) or (len(ports) != 1):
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
    owner = default_network.get("labels", {}).get("io.github.numpde.nmr-gui.runtime-working-dir")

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
        "interval": "30s",
        "timeout": "30s",
        "retries": 3,
        "start_period": "1m0s",
        "start_interval": "5s",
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


def assert_production_browser(config: dict[str, Any]) -> None:
    """Require isolated production-boundary proofs against the deployed web image."""

    web = config["services"]["web"]
    browser = config["services"]["browser-tests"]
    dev = config["services"]["dev"]

    if web.get("network_mode") != "none":
        raise AssertionError("production-shaped web must have no external network")

    if browser.get("network_mode") != "service:web":
        raise AssertionError("browser probe must share only the web network namespace")

    if dev.get("network_mode") != "service:web":
        raise AssertionError("Vite probe must share only the web network namespace")

    limits = (dev.get("cpus"), dev.get("mem_limit"), dev.get("pids_limit"))

    if limits != (1, "1073741824", 128):
        raise AssertionError(f"Vite startup proof CPU, memory and PID limits drifted: {limits!r}")

    required_proofs = {
        "tests/e2e/csp-svg-presentation.test.mjs",
        "tests/e2e/startup-containment.test.mjs",
        "tests/e2e/startup-loading.test.mjs",
        "tests/e2e/workspace-dev-startup.test.mjs",
        "tests/e2e/resource-revalidation.test.mjs",
        "tests/e2e/resource-refresh.test.mjs",
        "tests/e2e/response-for-action.test.mjs",
        "tests/e2e/streamed-response-observation.test.mjs",
        "tests/e2e/accessibility-world-observation.test.mjs",
        "tests/e2e/credential-invitation.test.mjs",
        "tests/e2e/description-editor-layout.test.mjs",
        "tests/e2e/column-workspace-layout.test.mjs",
        "tests/e2e/layout-containment.test.mjs",
        "tests/e2e/tray-overlap.test.mjs",
        "tests/e2e/workspace-pan-interaction.test.mjs",
        "tests/e2e/result-presentation-layout.test.mjs",
        "tests/e2e/card-press-feedback.test.mjs",
        "tests/e2e/card-text-selection.test.mjs",
        "tests/e2e/debug-menu.test.mjs",
        "tests/e2e/member-navigation.test.mjs",
        "tests/e2e/job-membership-card.test.mjs",
        "tests/e2e/opaque-identifier.test.mjs",
        "tests/e2e/column-filter-performance.test.mjs",
        "tests/e2e/column-filter-header.test.mjs",
        "tests/e2e/identifier-alignment.test.mjs",
        "tests/e2e/theme-contrast.test.mjs",
        "tests/e2e/theme-startup.test.mjs",
        "tests/e2e/gui-update-notice.test.mjs",
        "tests/e2e/about-page.test.mjs",
    }

    missing_proofs = required_proofs.difference(browser.get("command", []))

    if missing_proofs:
        raise AssertionError(f"Production browser lane is missing required proof files: {sorted(missing_proofs)!r}")

    for (name, service) in (("web", web), ("browser probe", browser), ("Vite", dev)):
        if "ports" in service:
            raise AssertionError(f"production-shaped {name} must not publish host ports")

        if service.get("read_only") is not True:
            raise AssertionError(f"production-shaped {name} must be read-only")

        if service.get("cap_drop") != ["ALL"]:
            raise AssertionError(f"production-shaped {name} must drop all capabilities")

        if service.get("security_opt") != ["no-new-privileges:true"]:
            raise AssertionError(f"production-shaped {name} must prevent privilege escalation")


def assert_depiction_browsers(config: dict[str, Any], update: bool) -> None:
    """Require isolated fixture servers and narrowly read-only browser clients."""

    services = config["services"]
    web = services["web"]
    dev = services["dev"]

    if web.get("network_mode") != "none":
        raise AssertionError("depiction web must have no external network")

    if dev.get("network_mode") != "service:web":
        raise AssertionError("depiction dev must share only the web namespace")

    for (name, server) in (("dev", dev), ("web", web)):
        if (server.get("read_only") is not True) or ("ports" in server):
            raise AssertionError(f"depiction {name} must be read-only and unpublished")

    if dev.get("environment", {}).get("NMR_GUI_TOPOLOGY") != "dev":
        raise AssertionError("depiction dev must expose its exact topology marker")

    visual_command = ["tests/e2e/molecule-structure-visual.test.mts"]

    command = [
        *visual_command,
        "tests/e2e/molecule-filter-browser.test.mjs",
    ]

    browser = services["browser-visual"]

    if browser.get("network_mode") != "service:web":
        raise AssertionError("depiction browser must share only the web namespace")

    if browser.get("command") != command:
        raise AssertionError("depiction browser command drifted")

    browser_environment = browser.get("environment", {})

    expected_endpoints = {
        "DEPICTION_DEV_URL": "http://127.0.0.1:5177/",
        "DEPICTION_WEB_URL": "http://127.0.0.1:8080/",
    }

    actual_endpoints = {name: browser_environment.get(name) for name in expected_endpoints}

    if actual_endpoints != expected_endpoints:
        raise AssertionError(f"depiction browser endpoints drifted: {actual_endpoints!r}")

    if "UPDATE_MOLECULE_BROWSER_REFERENCES" in browser_environment:
        raise AssertionError("ordinary depiction browser must not enable update mode")

    if browser.get("read_only") is not True:
        raise AssertionError("depiction browser root must be read-only")

    if browser.get("user") != "pwuser":
        raise AssertionError("depiction browser must run as pwuser")

    if browser.get("cap_drop") != ["ALL"]:
        raise AssertionError("depiction browser must drop all capabilities")

    if browser.get("security_opt") != ["no-new-privileges:true"]:
        raise AssertionError("depiction browser must prevent privilege escalation")

    if any(
        ((volume.get("type") == "bind") and (volume.get("read_only") is not True))
        for volume in browser.get("volumes", [])
    ):
        raise AssertionError("depiction browser must have no writable bind")

    if not update:
        return

    writer = services["browser-reference-update"]

    if writer.get("network_mode") != "service:web":
        raise AssertionError("reference writer must share only the web namespace")

    if writer.get("command") != visual_command:
        raise AssertionError("reference writer visual command drifted")

    if writer.get("environment", {}).get("DEPICTION_WEB_URL") != ("http://127.0.0.1:8080/"):
        raise AssertionError("reference writer web endpoint drifted")

    expected_user = f"{os.getuid()}:{os.getgid()}"

    if writer.get("user") != expected_user:
        raise AssertionError(f"reference writer user drifted: {writer.get('user')!r}")

    if writer.get("read_only") is not True:
        raise AssertionError("reference writer root must be read-only")

    if writer.get("cap_drop") != ["ALL"]:
        raise AssertionError("reference writer must drop all capabilities")

    if writer.get("security_opt") != ["no-new-privileges:true"]:
        raise AssertionError("reference writer must prevent privilege escalation")

    if writer.get("environment", {}).get("UPDATE_MOLECULE_BROWSER_REFERENCES") != "1":
        raise AssertionError("reference writer must enable browser update mode")

    writable_binds = [
        volume
        for volume in writer.get("volumes", [])
        if (volume.get("type") == "bind") and (volume.get("read_only") is not True)
    ]

    if (
        (len(writable_binds) != 1) or
        (
            writable_binds[0].get("target") != ("/work/tests/e2e/fixtures/molecule-structure/references")
        )
    ):
        raise AssertionError(f"reference writer authority drifted: {writable_binds!r}")


class RuntimeComposeShapeTests(unittest.TestCase):
    """Report drift against the runtime lane that produced it."""

    @classmethod
    def setUpClass(cls) -> None:
        fixture_dir = os.environ.get("NMR_GUI_RENDERED_COMPOSE_DIR")

        if fixture_dir is None:
            raise RuntimeError("runtime/compose/check must set NMR_GUI_RENDERED_COMPOSE_DIR")

        cls.fixture_dir = Path(fixture_dir)

    def config(self, name: str) -> dict[str, Any]:
        config = load_config(self.fixture_dir / f"{name}.json")
        (lane, project, services) = _MODEL_IDENTITIES[name]

        assert_model_identity(
            config,
            lane=lane,
            project=project,
            services=services,
        )

        return config

    def test_signed_lifecycle_authority(self) -> None:
        """Each browser receives only the capability files required by its scenario."""

        common_targets = {
            "/work/tests/e2e",
            "/run/nmr-lifecycle/tls.crt",
        }

        for scenario in ("job", "upload", "invitation"):
            with self.subTest(scenario=scenario):
                config = self.config(f"signed-{scenario}")
                browser = config["services"]["browser"]

                expected = (
                    common_targets
                    | (set() if scenario == "invitation" else {"/run/nmr-lifecycle/user-signing.private.json"})
                    | (
                        {
                            "/run/nmr-lifecycle/provider-signing.private.json",
                            "/run/nmr-lifecycle/sign-request.js",
                            "/run/nmr-lifecycle/user-invitation.txt",
                        }
                        if scenario == "job"
                        else {"/run/nmr-lifecycle/user-invitation.txt"}
                        if scenario == "invitation"
                        else {"/work/app/src", "/api-contract", "/work/app/scripts/api-contract-inputs.mjs"}
                    )
                )

                mounts = browser["volumes"]

                self.assertEqual({mount["target"] for mount in mounts}, expected)

                for mount in mounts:
                    self.assertEqual(mount["type"], "bind")
                    self.assertIs(mount["read_only"], True)

                for key in ("PROVIDER_CREDENTIAL", "SIGN_REQUEST_EXAMPLE"):
                    self.assertEqual(
                        f"NMR_SIGNED_JOB_LIFECYCLE_{key}" in browser["environment"],
                        scenario == "job",
                    )

                self.assertIs(browser["read_only"], True)
                self.assertEqual(browser["user"], "pwuser")

                for service in config["services"].values():
                    self.assertNotIn("ports", service)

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

    def test_production_browser_lane(self) -> None:
        assert_production_browser(self.config("production-browser"))

    def test_production_browser_required_proofs_allow_additions_and_reordering(self) -> None:
        config = self.config("production-browser")
        command = config["services"]["browser-tests"]["command"]
        required = command[0]

        command.reverse()
        command.append("tests/e2e/additional-proof.test.mjs")
        assert_production_browser(config)
        command.remove(required)

        with self.assertRaises(AssertionError) as failure:
            assert_production_browser(config)

        self.assertIn(required, str(failure.exception))

    def test_depiction_browser_lanes(self) -> None:
        assert_depiction_browsers(self.config("depiction"), update=False)

    def test_depiction_reference_update_lane(self) -> None:
        assert_depiction_browsers(self.config("depiction-update"), update=True)

    def test_review_storage_and_security_after_native_inheritance(self) -> None:
        assert_review_storage(self.config("ui-review"))


if __name__ == "__main__":
    unittest.main()
