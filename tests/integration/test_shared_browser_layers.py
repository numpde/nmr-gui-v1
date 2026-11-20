"""Exercise sharing failures without requiring Docker or either built image."""
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch


SPEC = importlib.util.spec_from_file_location("shared_browser_layers", Path(__file__).with_name("shared-browser-layers.py"))
sharing = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sharing)
REFERENCES = ("gui:built", "api:built")


def image(number, suffix):
    return {"Id": "sha256:" + str(number) * 64, "Os": "linux", "Architecture": "amd64",
            "RootFS": {"Type": "layers", "Layers": ["sha256:" + letter * 64 for letter in "abcd" + suffix]}}


class SharedBrowserLayerTests(unittest.TestCase):
    def setUp(self):
        self.images = [image(1, "e"), image(2, "fa")]

    def inspect(self, images=None, status=0, stderr=""):
        result = subprocess.CompletedProcess([], status, json.dumps(self.images if images is None else images), stderr)
        return patch.object(sharing.subprocess, "run", return_value=result)

    def test_uses_one_inspection_call_and_allows_different_browser_layers(self):
        with self.inspect() as run:
            images, prefix = sharing.check_images(REFERENCES)
        self.assertEqual(images, self.images)
        self.assertEqual(prefix, self.images[0]["RootFS"]["Layers"][:4])
        run.assert_called_once_with(["docker", "image", "inspect", "--", *REFERENCES],
                                    capture_output=True, text=True, timeout=30)

    def test_each_shared_layer_must_match(self):
        for index, name in enumerate(sharing.SHARED_LAYERS):
            with self.subTest(layer=name):
                images = deepcopy(self.images)
                images[1]["RootFS"]["Layers"][index] = "sha256:" + "f" * 64
                with self.inspect(images), self.assertRaisesRegex(ValueError, f"do not share the {name} layer"):
                    sharing.check_images(REFERENCES)

    def test_rejects_missing_image_even_with_partial_inspection_output(self):
        with self.inspect(self.images[:1], status=1, stderr="No such image: api:built"), self.assertRaisesRegex(ValueError, "Cannot inspect.*No such image: api:built"):
            sharing.check_images(REFERENCES)

    def test_rejects_incomplete_inventory(self):
        for records in ({}, [], self.images[:1], [self.images[0], None]):
            with self.subTest(records=records), self.inspect(records), self.assertRaises(ValueError):
                sharing.check_images(REFERENCES)

    def test_rejects_missing_or_malformed_layers(self):
        for rootfs in (None, {}, {"Type": "layers", "Layers": []},
                       {"Type": "layers", "Layers": ["not-a-hash"] * 4}):
            images = deepcopy(self.images)
            images[1]["RootFS"] = rootfs
            with self.subTest(rootfs=rootfs), self.inspect(images), self.assertRaises(ValueError):
                sharing.check_images(REFERENCES)

    def test_rejects_different_platforms(self):
        for field, value in (("Os", "windows"), ("Architecture", "arm64"), ("Variant", "v8")):
            images = deepcopy(self.images)
            images[1][field] = value
            with self.subTest(field=field), self.inspect(images), self.assertRaisesRegex(ValueError, "different platforms"):
                sharing.check_images(REFERENCES)

    def test_rejects_unreadable_metadata(self):
        result = subprocess.CompletedProcess([], 0, "not JSON", "")
        with patch.object(sharing.subprocess, "run", return_value=result), self.assertRaisesRegex(ValueError, "unreadable image metadata"):
            sharing.check_images(REFERENCES)


if __name__ == "__main__":
    unittest.main(verbosity=2)
