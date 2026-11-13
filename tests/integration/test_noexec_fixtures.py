"""Keep executable test doubles on the repository mount, not in noexec /tmp."""
import ast
from pathlib import Path
import unittest


def unsafe_fixture_operations(source):
    findings = []
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
            continue
        if node.func.attr in {"chmod", "fchmod"}:
            # An unknown mode cannot establish that execute permission is absent.
            mode = node.args[-1] if node.args else None
            if not isinstance(mode, ast.Constant) or not isinstance(mode.value, int) or mode.value & 0o111:
                findings.append((node.lineno, "setting executable or unknown file mode"))
        if node.func.attr in {"write_text", "write_bytes"} and node.args:
            content = node.args[0]
            if isinstance(content, ast.Constant) and isinstance(content.value, (str, bytes)):
                prefix = b"#!" if isinstance(content.value, bytes) else "#!"
                if content.value.startswith(prefix):
                    findings.append((node.lineno, "writing an executable script"))
    return findings


class NoexecFixtureTests(unittest.TestCase):
    def test_detects_temporary_executable_patterns(self):
        self.assertTrue(unsafe_fixture_operations('path.chmod(0o755)'))
        self.assertTrue(unsafe_fixture_operations('os.chmod(path, mode)'))
        self.assertTrue(unsafe_fixture_operations('path.write_text("#!/bin/sh\\n")'))
        self.assertFalse(unsafe_fixture_operations('path.chmod(0o600)'))
        self.assertFalse(unsafe_fixture_operations('path.symlink_to(fixture)'))

    def test_policy_tests_use_repository_owned_executables(self):
        directory = Path(__file__).parent
        findings = []
        for path in sorted(directory.glob("test_*.py")):
            findings.extend(f"{path.name}:{line}: {reason}" for line, reason in
                            unsafe_fixture_operations(path.read_text(encoding="utf-8")))
        self.assertEqual(findings, [], "Use executable fixtures on the repository mount; /tmp is noexec.")
