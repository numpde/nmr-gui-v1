from contextlib import redirect_stdout
import importlib.util
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from linux_idmap import IdMap, IdRange


path = Path(__file__).resolve().parents[2] / "docker/operations/host-output-identity.py"
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("contract_output_identity", path)
subject = importlib.util.module_from_spec(spec)

spec.loader.exec_module(subject)


class HostOutputIdentityTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()

        self.addCleanup(self.directory.cleanup)
        self.owner = os.stat(self.directory.name)

    def select(self, uid_map, gid_map):
        result = type("Observation", (), {"uid_map": uid_map, "gid_map": gid_map})()
        output = io.StringIO()

        with (
            patch.object(subject, "probe_identity", return_value=result) as probe,
            patch.object(subject.sys, "argv", ["identity", self.directory.name, "pinned-image"]),
            patch.dict(os.environ, {"DOCKER_HOST": "unix:///selected.sock"}),
            redirect_stdout(output),
        ):
            subject.main()

        self.assertEqual(probe.call_args.args[0].endpoint, "unix:///selected.sock")

        return output.getvalue()

    def test_native_probe_uses_the_preloaded_package_without_its_archive(self):
        import linux_idmap

        self.assertFalse(Path(linux_idmap.__file__).exists())
        output = io.StringIO()

        with (
            patch.object(
                subject.sys,
                "argv",
                ["identity", self.directory.name, os.environ["NMR_GUI_HOST_PROBE_IMAGE"]]
            ),
            redirect_stdout(output),
        ):
            self.assertEqual(0, subject.main())

        self.assertRegex(output.getvalue(), r"^\d+ \d+\n$")

    def test_rootless_map_uses_container_owner_ids(self):
        uid = IdMap([IdRange(inside=0, outside=self.owner.st_uid, length=1)])
        gid = IdMap([IdRange(inside=0, outside=self.owner.st_gid, length=1)])

        self.assertEqual(self.select(uid, gid), "0 0\n")

    def test_identity_map_preserves_host_owner_ids(self):
        identity = IdMap([IdRange(inside=0, outside=0, length=4294967295)])

        self.assertEqual(self.select(identity, identity), f"{self.owner.st_uid} {self.owner.st_gid}\n")

    def test_uid_and_gid_maps_are_independent(self):
        uid = IdMap([IdRange(inside=4, outside=self.owner.st_uid, length=1)])
        gid = IdMap([IdRange(inside=8, outside=self.owner.st_gid, length=1)])

        self.assertEqual(self.select(uid, gid), "4 8\n")

    def test_unmapped_owner_is_rejected(self):
        empty = IdMap([IdRange(inside=0, outside=self.owner.st_uid + 1, length=1)])

        with self.assertRaises(ValueError):
            self.select(empty, empty)

    def test_symlink_directory_is_rejected_before_probe(self):
        link = Path(self.directory.name) / "link"

        link.symlink_to(self.directory.name, target_is_directory=True)

        with (
            patch.object(subject.sys, "argv", ["identity", str(link), "image"]),
            patch.object(subject, "probe_identity") as probe,
        ):
            with self.assertRaises(ValueError):
                subject.main()

        probe.assert_not_called()

    def test_probe_failure_does_not_produce_an_identity(self):
        output = io.StringIO()

        with (
            patch.object(subject.sys, "argv", ["identity", self.directory.name, "image"]),
            patch.dict(os.environ, {"DOCKER_HOST": "unix:///selected.sock"}),
            patch.object(subject, "probe_identity", side_effect=RuntimeError("probe failed")),
            redirect_stdout(output),
        ):
            with self.assertRaisesRegex(RuntimeError, "probe failed"):
                subject.main()

        self.assertEqual(output.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
