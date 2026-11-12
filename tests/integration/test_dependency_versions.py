"""Fixed dependency policy, with the same version table in API and GUI test suites.

The table below owns expected versions. Dockerfiles, Make and package metadata
are checked against it; tests never fetch versions or rewrite those inputs.
Update both version tables together. Each suite reads only its own checkout;
its source readers follow that repository's maintained layout.

Python's Debian image serves wheel-based API lanes; Alpine serves lightweight
checks and the GUI proxy. Node uses Debian in both repos so its binary also runs
in the API signing-example and Ubuntu browser-test images. Identical image
digests share layers on one Docker engine; equal package versions alone do not.
Application lockfiles remain the authority for their exact transitive packages.
"""

from pathlib import Path
import ast
import json
import re
import tomllib
import unittest


# Fixed versions: change here first, then align the declarations reported by tests.
VERSIONS = {
    "node": "24.21.0",                 # Node 24 LTS
    "setuptools": "84.0.0",            # explicit API package builder
    "npm": "11.19.0",                  # bundled with the pinned Node image
    "python": "3.13.15",               # supported Python 3.13 release line
    "django": "5.2",                   # Django 5.2 LTS; patches live in the lock
    "postgres": "17",                  # retain the persistent database major
    "playwright": "1.61.1",            # package and browser image must match
    "nginx": "1.29-alpine",
    "jq": "1.8.1",
    "dockerfile": "1.7",
}
IMAGES = {
    "node": f"docker.io/library/node:{VERSIONS['node']}-bookworm-slim@sha256:0e0ff40c39bc087845bfb27465a0df4ea419520094bc35842ff83dd8cbe6f9b6",
    "python_slim": f"docker.io/library/python:{VERSIONS['python']}-slim-bookworm@sha256:2325bb286ec344af3e5898cc224b5844e2707ac6e26b1632516fd3edc84a5e26",
    "python_alpine": f"docker.io/library/python:{VERSIONS['python']}-alpine3.24@sha256:1a63a53928ce53d2b0baf08092a703f4840ac5dfbd61fd48802dbf48e08c801e",
    "postgres": f"docker.io/library/postgres:{VERSIONS['postgres']}@sha256:5c855ad7b85e68e48a62f34662853f38b57c1c1d80f3a927ab58034fd6d31c5e",
    "playwright": f"mcr.microsoft.com/playwright:v{VERSIONS['playwright']}-noble@sha256:5b8f294aff9041b7191c34a4bab3ac270157a28774d4b0660e9743297b697e48",
    "nginx": f"docker.io/nginxinc/nginx-unprivileged:{VERSIONS['nginx']}@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6",
    "jq": f"ghcr.io/jqlang/jq:{VERSIONS['jq']}@sha256:4f34c6d23f4b1372ac789752cc955dc67c2ae177eb1b5860b75cdc5091ce6f91",
    "dockerfile": f"docker/dockerfile:{VERSIONS['dockerfile']}@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e",
}

# These packages belong only to the offline API Compose-rendering checker.
CHECK_PACKAGES = {
    "bash": "5.3.9-r1",
    "docker-cli": "29.5.3-r1",
    "docker-cli-compose": "5.1.4-r1",
    "make": "4.4.1-r4",
}


class DependencyVersionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Both maintained container suites set cwd to their mounted checkout.
        cls.root = Path.cwd()
        if (cls.root / "pyproject.toml").is_file():
            cls.project = tomllib.loads((cls.root / "pyproject.toml").read_text())
            if cls.project["project"]["name"] != "nmr-api-v1":
                raise AssertionError("Dependency policy requires the API or GUI checkout as cwd")
            cls.api = True
        else:
            cls.project = json.loads((cls.root / "app/package.json").read_text())
            if cls.project["name"] != "workspace-app":
                raise AssertionError("Dependency policy requires the API or GUI checkout as cwd")
            cls.api = False

    def text(self, path):
        return (self.root / path).read_text(encoding="utf-8")

    def make_sources(self):
        entrypoint = self.root / "Makefile"
        if self.api:
            return [entrypoint]
        # GUI modules use this single literal include form, without nested includes.
        modules = re.findall(
            r"(?m)^include \$\(NMR_GUI_MAKE_ROOT\)(docker/operations/make/[a-z-]+\.mk)$",
            entrypoint.read_text(),
        )
        directives = re.findall(r"(?m)^[\t ]*(?:-?include|sinclude)\b", entrypoint.read_text())
        self.assertEqual(len(modules), len(directives), "Unsupported GUI Make include form")
        paths = [self.root / module for module in modules]
        for path in paths:
            self.assertIsNone(re.search(r"(?m)^[\t ]*(?:-?include|sinclude)\b", path.read_text()))
        return [entrypoint, *paths]

    def test_base_image_declarations(self):
        if self.api:
            expected = {
                "containers/checks/Dockerfile": [IMAGES["python_alpine"]],
                "containers/runtime/Dockerfile": [IMAGES["python_slim"]],
                "containers/openapi-validator/Dockerfile": [IMAGES["python_slim"]],
                "containers/test/Dockerfile": [
                    IMAGES["python_slim"], IMAGES["node"], IMAGES["jq"],
                    "nmr_api_test_runner",
                ],
                "repository_checks/dependency_lock/Dockerfile": [IMAGES["python_slim"]],
            }
            actual_paths = {
                str(p.relative_to(self.root))
                for directory in ("containers", "repository_checks/dependency_lock")
                for p in (self.root / directory).rglob("Dockerfile")
            }
            self.assertEqual(
                set(expected),
                actual_paths,
                msg="Classify each Dockerfile in the dependency policy",
            )
            for path, images in expected.items():
                with self.subTest(path=path):
                    actual = re.findall(r"(?m)^FROM\s+(?:--platform=\S+\s+)?(\S+)", self.text(path))
                    self.assertEqual(
                        images,
                        actual,
                        msg=f"{path}: expected fixed base images from IMAGES",
                    )
        else:
            expected = {
                "DOCKER_BASE_IMAGE_NODE": IMAGES["node"],
                "DOCKER_BASE_IMAGE_PYTHON_PROXY": IMAGES["python_alpine"],
                "DOCKER_BASE_IMAGE_NGINX": IMAGES["nginx"],
                "DOCKER_BASE_IMAGE_PLAYWRIGHT": IMAGES["playwright"],
            }
            actual = re.findall(r"(?m)^(DOCKER_BASE_IMAGE_[A-Z_]+)\s*=\s*(\S+)\s*$", "\n".join(path.read_text() for path in self.make_sources()))
            self.assertEqual(
                len(expected),
                len(actual),
                msg="Makefile: missing, duplicate or unclassified base image assignment",
            )
            self.assertEqual(
                expected,
                dict(actual),
                msg="Makefile: base image pins differ from IMAGES",
            )

    def test_literal_image_pins(self):
        # Include Compose anchors and Dockerfile frontend pins as well as FROM.
        # Repository-owned image variables and stage wiring have separate suite checks.
        directories = ("containers", "compose", "repository_checks/dependency_lock") if self.api else ("docker",)
        paths = self.make_sources()
        for directory in directories:
            paths.extend(
                p for p in (self.root / directory).rglob("*")
                if p.name == "Dockerfile" or p.suffix in (".yml", ".yaml")
            )
        seen = set()
        for path in sorted(paths):
            for number, line in enumerate(path.read_text().splitlines(), 1):
                if line.lstrip().startswith("#") and not line.startswith("# syntax="):
                    continue
                for ref in re.findall(r"(?:docker\.io/|ghcr\.io/|mcr\.microsoft\.com/|docker/dockerfile:)[A-Za-z0-9_./:@-]+", line):
                    with self.subTest(path=str(path.relative_to(self.root)), line=number):
                        self.assertIn(
                            ref,
                            IMAGES.values(),
                            msg=f"Unapproved image reference: {ref}; use IMAGES",
                        )
                    seen.add(ref)
        required = ("node", "python_slim", "python_alpine", "postgres", "jq", "dockerfile") if self.api else ("node", "python_alpine", "nginx", "playwright")
        self.assertEqual(
            {IMAGES[key] for key in required},
            seen,
            msg="Expected image declarations were not all inspected",
        )

    def test_package_versions(self):
        if self.api:
            actual = dict(re.findall(r"([a-z][a-z-]+)=([0-9][^\s]+)", self.text("containers/checks/Dockerfile")))
            self.assertEqual(
                CHECK_PACKAGES,
                actual,
                msg="containers/checks/Dockerfile: fixed Alpine tooling packages differ",
            )
            self.assertEqual(
                ["setuptools==" + VERSIONS["setuptools"]],
                self.project["build-system"]["requires"],
            )
            locked_build = re.findall(r"(?m)^([a-z-]+)==([^\s]+)", self.text("requirements.build.lock"))
            self.assertEqual(
                [("setuptools", VERSIONS["setuptools"])],
                locked_build,
                msg="requirements.build.lock: expected only the fixed package builder",
            )
            minor = ".".join(VERSIONS["python"].split(".")[:2])
            self.assertEqual(
                f">={minor}",
                self.project["project"]["requires-python"],
                msg="pyproject.toml: Python support must agree with the tested interpreter",
            )
            self.assertIn(
                f"Django>={VERSIONS['django']},<5.3",
                self.project["project"]["dependencies"],
            )
            locked = re.findall(r"(?m)^django==([^\s]+)", self.text("requirements.runtime.lock"))
            self.assertEqual(
                1,
                len(locked),
                msg="requirements.runtime.lock: expected one Django pin",
            )
            self.assertTrue(
                locked[0].startswith(VERSIONS["django"] + "."),
                msg="Django lock must stay on the selected LTS line",
            )
        else:
            self.assertEqual(
                VERSIONS["node"],
                self.project["engines"]["node"],
                msg="app/package.json: Node engine must match the build image",
            )
            self.assertEqual(
                "npm@" + VERSIONS["npm"],
                self.project["packageManager"],
                msg="app/package.json: npm must match the Node image",
            )
            self.assertEqual(
                VERSIONS["playwright"],
                self.project["devDependencies"]["playwright"],
                msg="app/package.json: Playwright must match its browser image",
            )
            lock = json.loads(self.text("app/package-lock.json"))
            self.assertEqual(
                self.project["engines"],
                lock["packages"][""]["engines"],
                msg="Refresh app/package-lock.json after changing engines",
            )
            for package in ("playwright", "playwright-core"):
                self.assertEqual(
                    VERSIONS["playwright"],
                    lock["packages"]["node_modules/" + package]["version"],
                    msg=f"app/package-lock.json: {package} must match the browser image",
                )

    def test_embedded_toolchain_alignment(self):
        if self.api:
            tree = ast.parse(self.text("repository_checks/dependency_lock/render.py"))
            values = [
                ast.literal_eval(node.value)
                for node in tree.body if isinstance(node, ast.Assign)
                for target in node.targets
                if isinstance(target, ast.Name) and target.id == "EXPECTED_PYTHON"
            ]
            self.assertEqual(
                [tuple(map(int, VERSIONS["python"].split(".")[:2]))],
                values,
                msg="Lock generation must use the selected Python interpreter",
            )
        else:
            text = self.text("docker/containers/browser-tests/Dockerfile")
            self.assertIn(
                "COPY --from=npm_deps /usr/local/bin/node /usr/bin/node",
                text,
                msg="Browser tests must use the same Node binary as the GUI build",
            )
            self.assertIn(
                "COPY --from=npm_deps /usr/local/lib/node_modules/npm /usr/lib/node_modules/npm",
                text,
                msg="Browser npm must match the GUI build",
            )


if __name__ == "__main__":
    unittest.main(verbosity=2)
