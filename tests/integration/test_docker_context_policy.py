"""Reject implicit engine selection and hard-coded defaults in GUI entrypoints."""

from pathlib import Path
import re
import unittest


REPO_ROOT = Path(__file__).resolve().parents[2]

# Ported from SECS's Docker boundary check. Context names select an endpoint
# only at admission; runtime code must not supply a default name or socket.
# Operators may still explicitly select a context named "default".
FORBIDDEN_SELECTIONS = (
    re.compile(r"--context(?:\s+|=)['\"]?default\b"),
    re.compile(r"DOCKER_CONTEXT.{0,40}['\"]default['\"]"),
    re.compile(r"\$\{(?:DOCKER_CONTEXT|context):?-['\"]?default\b"),
    re.compile(r"\b(?:DOCKER_CONTEXT|context)\s*(?:=|\bor\b)\s*['\"]?default\b"),
    re.compile(r"(?:unix://)?/(?:var/run/docker\.sock|run/user/\d+/.*docker\.sock)"),
    re.compile(r"\bcontext['\"]?\s*,?\s*['\"]?show\b"),
)


class DockerContextPolicyTests(unittest.TestCase):
    def test_runtime_boundaries_have_no_implicit_context_or_socket_fallback(self):
        runtime_files = [
            REPO_ROOT / "Makefile",
            *sorted(
                path
                for path in (REPO_ROOT / "docker").rglob("*")
                if path.suffix in {".py", ".sh", ".yml", ".yaml", ".mk"}
            ),
        ]
        for path in runtime_files:
            source = path.read_text()
            for pattern in FORBIDDEN_SELECTIONS:
                with self.subTest(path=path.relative_to(REPO_ROOT), pattern=pattern.pattern):
                    self.assertIsNone(
                        pattern.search(source), f"implicit Docker selection in {path}"
                    )

    def test_policy_flags_implicit_selection_forms(self):
        for source in (
            "docker --context default ps",
            "docker --context=default ps",
            'context=${DOCKER_CONTEXT:-"default"}',
            'context=${DOCKER_CONTEXT:-default}',
            'context=${DOCKER_CONTEXT-default}',
            'context = context or "default"',
            'DOCKER_HOST=unix:///var/run/docker.sock',
            'DOCKER_HOST=unix:///run/user/1000/docker.sock',
            'docker context show',
            '["context", "show"]',
        ):
            with self.subTest(source=source):
                self.assertTrue(any(pattern.search(source) for pattern in FORBIDDEN_SELECTIONS))

    def test_policy_allows_explicit_selection_and_pinned_endpoints(self):
        for source in (
            'docker context inspect "$context"',
            '["context", "inspect", context]',
            'context = os.environ.get("DOCKER_CONTEXT")',
            'os.environ["DOCKER_HOST"] = f"unix://{endpoint_identity}"',
        ):
            with self.subTest(source=source):
                self.assertFalse(any(pattern.search(source) for pattern in FORBIDDEN_SELECTIONS))


if __name__ == "__main__":
    unittest.main()
