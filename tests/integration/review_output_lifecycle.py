"""Drive maintained Make review targets against an isolated renderer/engine fixture."""

from __future__ import annotations

import os
import hashlib
import json
import importlib.util
import io
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tarfile
import threading
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]


class ReviewOutputLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()

        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)

        hooks = self.root / 'test-hooks'

        hooks.mkdir()
        (hooks / 'sitecustomize.py').symlink_to(ROOT / 'tests/integration/filesystem_faults.py')

        operations = self.root / 'docker/operations'

        operations.mkdir(parents=True)

        for name in ('review-output.py', 'local_state.py'):
            shutil.copyfile(ROOT / 'docker/operations' / name, operations / name)

        (self.root / 'app/scripts').mkdir(parents=True)
        shutil.copyfile(ROOT / 'app/scripts/review-captures.json', self.root / 'app/scripts/review-captures.json')

        shutil.copyfile(ROOT / 'tests/integration/review-engine.py', self.root / 'renderer.py')
        (self.root / 'bin').mkdir()
        engine = self.root / 'bin/docker'

        engine.symlink_to(self.root / 'renderer.py')
        engine.chmod(0o700)

        (self.root / 'Makefile').write_text(
            f'SHELL := bash\n'
            f'.SHELLFLAGS := -eu -o pipefail -c\n'
            f'unexport UI_REVIEW_NAME\n'
            f'include {ROOT}/docker/operations/make/ui-review.mk\n'
            f'UI_REVIEW_COMPOSE := python3 renderer.py\n'
            f'ENSURE_NPM_DEPS_IMAGE = true\n'
            f'SELECT_HOST_OUTPUT_IDENTITY = container_uid=1000; container_gid=1000\n'
            f'define RUN_WITH_NPM_DEPS_IMAGE_LOCK\n'
            f'\t@$(MAKE) --no-print-directory $(1)\n'
            f'endef\n'
            f'guard-non-root-host-writes guard-host-output-tools guard-npm-deps-build-fingerprint-valid guard-docker-base-images/browser-present:\n'
            f'\t@true\n'
        )

        self.environment = {
            **os.environ,
            'PYTHONPATH': str(hooks),
            'FIXTURE_ROOT': str(self.root),
            'PATH': str(self.root / 'bin') + os.pathsep + os.environ['PATH'],
            'PYTHONDONTWRITEBYTECODE': '1',
        }

        self.state = self.root / 'tmp/ui-review/welcome'

    def review(self, *arguments, kind='welcome'):
        return subprocess.run(
            ['make', '--no-print-directory', f'ui-review/{kind}', *arguments],
            cwd=self.root,
            env=self.environment,
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )

    def assert_settled(self, *, failed=False, kind='welcome'):
        state = self.root / 'tmp/ui-review' / kind
        names = ['latest', 'retire.log'] + (['failed'] if failed else [])

        self.assertEqual(sorted(names), sorted(path.name for path in state.iterdir()))
        self.assertFalse((self.root / 'active').exists())

    def test_repeated_named_captures_keep_one_complete_bundle(self):
        for name in ('first', 'second', 'third'):
            result = self.review(f'UI_REVIEW_NAME={name}')

            self.assertEqual(0, result.returncode, result.stderr)
            self.assert_settled()
            self.assertEqual([f'{name}-capture.json'], [p.name for p in (self.state / 'latest').glob('*-capture.json')])

        self.assertFalse((self.root / 'ui-review').exists())
        self.assertLess(sum(p.stat().st_size for p in self.state.rglob('*') if p.is_file()), 10000)

    def test_reference_kind_and_name_survive_recursive_make(self):
        result = self.review(kind='references')

        self.assertEqual(0, result.returncode, result.stderr)
        self.assert_settled(kind='references')
        self.assertTrue((self.root / 'tmp/ui-review/references/latest/round-01/capture.json').is_file())

    def test_invalid_manifest_grammar_never_starts_native_work(self):
        for manifest in (
            '../escape.json',
            '/outside.json',
            'x//result.json',
            'x/./result.json',
            '{unknown}.json',
            'x:result.json',
        ):
            with self.subTest(manifest=manifest):
                contract_path = self.root / 'app/scripts/review-captures.json'
                contract = json.loads(contract_path.read_text())
                contract['welcome']['manifest'] = manifest

                contract_path.write_text(json.dumps(contract))
                result = self.review()

                self.assertNotEqual(0, result.returncode)
                self.assertIn('Capture manifest must remain inside its output directory', result.stderr)
                self.assertFalse((self.root / 'tmp').exists())

    def test_changed_capture_definition_controls_default_and_manifest_without_owner_edits(self):
        contract_path = self.root / 'app/scripts/review-captures.json'
        contract = json.loads(contract_path.read_text())
        contract['references']['defaultName'] = 'contract-default'
        contract['references']['manifest'] = 'evidence/{name}-summary.json'

        contract_path.write_text(json.dumps(contract))
        result = self.review(kind='references')

        self.assertEqual(0, result.returncode, result.stderr)

        self.assertTrue(
            (self.root / 'tmp/ui-review/references/latest/evidence/contract-default-summary.json').is_file()
        )

    def test_failure_preserves_latest_and_success_clears_failed_capture(self):
        self.assertEqual(0, self.review('UI_REVIEW_NAME=good').returncode)
        (self.root / 'fail').touch()
        result = self.review('UI_REVIEW_NAME=bad')

        self.assertNotEqual(0, result.returncode)
        self.assert_settled(failed=True)
        self.assertTrue((self.state / 'latest/good-capture.json').is_file())
        self.assertTrue((self.state / 'failed/bad-capture.json').is_file())
        (self.root / 'fail').unlink()
        self.assertEqual(0, self.review().returncode)
        self.assert_settled()

    def test_unconfirmed_retirement_preserves_pending_and_next_run_recovers(self):
        self.assertEqual(0, self.review().returncode)
        (self.root / 'pause').touch()

        process = subprocess.Popen(
            ['python3', '-B', 'docker/operations/review-output.py'],
            cwd=self.root,
            env={**self.environment, 'UI_REVIEW_KIND': 'welcome', 'UI_REVIEW_CAPTURE_NAME': 'interrupted'},
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        self.addCleanup(self.stop, process)
        self.wait_active()
        (self.root / 'retire-fails').touch()
        process.send_signal(signal.SIGTERM)
        (_, error) = process.communicate(timeout=10)

        self.assertEqual(143, process.returncode, error)
        self.assertTrue((self.state / '.pending/capture.log').is_file())
        self.assertTrue((self.root / 'volume/interrupted-capture.json').is_file())
        self.assertTrue((self.root / 'active').exists())
        before = sorted(p.name for p in self.state.iterdir())

        self.assertNotEqual(0, self.review().returncode)
        self.assertEqual(before, sorted(p.name for p in self.state.iterdir()))
        (self.root / 'retire-fails').unlink()
        (self.root / 'pause').unlink()
        self.assertEqual(0, self.review().returncode)
        self.assert_settled()

    def test_failed_capture_keeps_its_status_when_diagnostic_cleanup_fails(self):
        (self.root / 'fail').touch()
        (self.root / 'bad-output').touch()
        (self.root / 'fault-rmtree').write_text('round-01')

        result = subprocess.run(
            ['python3', '-B', 'docker/operations/review-output.py'],
            cwd=self.root,
            env={**self.environment, 'UI_REVIEW_KIND': 'references'},
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )

        self.assertEqual(7, result.returncode, result.stderr)
        self.assertFalse((self.root / 'active').exists())

        for marker in ('fail', 'bad-output', 'fault-rmtree'):
            (self.root / marker).unlink()

        retry = self.review(kind='references')

        self.assertEqual(0, retry.returncode, retry.stderr)
        self.assert_settled(kind='references')

    def test_cancelled_capture_retires_and_next_run_needs_no_housekeeping(self):
        (self.root / 'pause').touch()

        process = subprocess.Popen(
            ['python3', '-B', 'docker/operations/review-output.py'],
            cwd=self.root,
            env={**self.environment, 'UI_REVIEW_KIND': 'welcome', 'UI_REVIEW_CAPTURE_NAME': 'cancelled'},
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        self.addCleanup(self.stop, process)
        self.wait_active()
        process.send_signal(signal.SIGTERM)
        (_, error) = process.communicate(timeout=10)

        self.assertEqual(143, process.returncode, error)
        self.assertFalse((self.root / 'active').exists())
        self.assertFalse((self.state / '.pending').exists())
        (self.root / 'pause').unlink()
        self.assertEqual(0, self.review().returncode)
        self.assert_settled()

    def test_explicit_exports_survive_later_automatic_cleanup_and_refuse_overwrite(self):
        export = self.root / 'kept'
        result = self.review(f'UI_REVIEW_DIRECTORY={export}')

        self.assertEqual(0, result.returncode, result.stderr)
        original = (export / 'welcome-capture.json').read_bytes()

        self.assertEqual(0, self.review('UI_REVIEW_NAME=later').returncode)
        self.assertEqual(original, (export / 'welcome-capture.json').read_bytes())
        self.assertNotEqual(0, self.review(f'UI_REVIEW_DIRECTORY={export}').returncode)
        self.assertEqual(original, (export / 'welcome-capture.json').read_bytes())
        self.assertFalse(list(self.root.glob('.review-export-*')))

    def test_symlink_output_root_is_preserved_without_outside_writes(self):
        outside = self.root / 'outside'

        outside.mkdir()
        (outside / 'keep').write_text('preserve')
        (self.root / 'tmp').symlink_to(outside, target_is_directory=True)
        self.assertNotEqual(0, self.review().returncode)
        self.assertEqual(['keep'], [p.name for p in outside.iterdir()])

    def test_export_publication_preserves_a_destination_created_after_admission(self):
        spec = importlib.util.spec_from_file_location('local_state', ROOT / 'docker/operations/local_state.py')
        state = importlib.util.module_from_spec(spec)

        spec.loader.exec_module(state)
        source = self.root / 'source'

        source.mkdir()
        (source / 'capture.json').write_text('{}')
        destination = self.root / 'raced-export'

        self.assertFalse(destination.exists())

        # An unrelated actor wins the name after the earlier admission check.
        destination.mkdir(mode=0o700)

        identity = destination.stat().st_ino

        with self.assertRaises(FileExistsError):
            state.publish_new_directory(staged_directory=source, published_directory=destination)

        self.assertEqual(identity, destination.stat().st_ino)
        self.assertEqual([], list(destination.iterdir()))
        self.assertTrue((source / 'capture.json').is_file())

    def test_verbose_failure_retains_a_bounded_log_and_next_run_recovers(self):
        (self.root / 'verbose').touch()
        result = self.review()

        self.assertNotEqual(0, result.returncode)
        self.assertLessEqual((self.state / 'failed/capture.log').stat().st_size, 1024 * 1024)
        (self.root / 'verbose').unlink()
        self.assertEqual(0, self.review().returncode)
        self.assert_settled()

    def test_concurrent_reviews_do_not_release_live_capture_state(self):
        (self.root / 'pause').touch()

        first = subprocess.Popen(
            ['make', '--no-print-directory', 'ui-review/welcome', 'UI_REVIEW_NAME=one'],
            cwd=self.root,
            env=self.environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        self.addCleanup(self.stop, first)
        self.wait_active()

        second = subprocess.Popen(
            ['make', '--no-print-directory', 'ui-review/welcome', 'UI_REVIEW_NAME=two'],
            cwd=self.root,
            env=self.environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        self.addCleanup(self.stop, second)
        time.sleep(0.1)
        self.assertIsNone(second.poll())
        self.assertTrue((self.root / 'volume/one-capture.json').exists())
        (self.root / 'pause').unlink()

        for process in (first, second):
            (_, error) = process.communicate(timeout=15)

            self.assertEqual(0, process.returncode, error)

        self.assert_settled()
        self.assertTrue((self.state / 'latest/two-capture.json').exists())

    def test_post_publish_cleanup_failure_is_reported_and_next_run_recovers(self):
        self.assertEqual(0, self.review('UI_REVIEW_NAME=old').returncode)
        (self.root / 'fault-rmtree').write_text('.pending')

        result = self.review('UI_REVIEW_NAME=new')

        self.assertNotEqual(0, result.returncode)
        self.assertTrue((self.state / 'latest/new-capture.json').exists())
        self.assertTrue((self.state / '.pending/old-capture.json').exists())
        self.assertFalse((self.root / 'active').exists())
        (self.root / 'fault-rmtree').unlink()
        self.assertEqual(0, self.review().returncode)
        self.assert_settled()

    def test_native_capture_progress_is_independent_of_child_output_volume(self):
        spec = importlib.util.spec_from_file_location(
            'native_review',
            ROOT / 'tests/integration/review_output_native.py'
        )

        native = importlib.util.module_from_spec(spec)

        spec.loader.exec_module(native)
        (self.root / 'tmp').mkdir()
        ready = self.root / 'ready'
        attempted = self.root / 'attempted'

        child = (
            f'import sys,time; from pathlib import Path; '
            f'attempted=Path({str(attempted)!r}); first=not attempted.exists(); attempted.touch(); '
            f'sys.stdout.write("x"*(2*1024*1024)); sys.stdout.flush(); '
            f'sys.stderr.write("x"*(2*1024*1024)); sys.stderr.flush(); '
            f'Path({str(ready)!r}).touch(); '
            f'time.sleep(30) if first else None'
        )

        launch = subprocess.Popen
        clock = time.monotonic

        def quiet_launch(*arguments, **options):
            # Suppress inherited test output, preserving any explicit pipe request.
            options.setdefault('stdout', subprocess.DEVNULL)

            options.setdefault('stderr', subprocess.DEVNULL)

            return launch(*arguments, **options)

        with (
            patch.multiple(
                native,
                ROOT=self.root,
                STATE=self.root / 'state',
                COMMAND=[sys.executable, '-I', '-B', '-c', child]
            ),
            patch.object(native, 'active', side_effect=lambda _service: 'fixture' if ready.exists() else ''),
            patch.object(native, 'settled'),
            patch.object(native, 'assert_capture_identity'),
            patch.object(native.subprocess, 'Popen', side_effect=quiet_launch),
            patch.object(native.time, 'monotonic', side_effect=lambda: clock() * 10),
        ):
            native.run_case('cancel')

    def test_transfer_rejects_unsafe_entries_and_declared_bounds_before_writing(self):
        state_spec = importlib.util.spec_from_file_location('local_state', ROOT / 'docker/operations/local_state.py')
        state = importlib.util.module_from_spec(state_spec)

        state_spec.loader.exec_module(state)

        with patch.dict(sys.modules, {'local_state': state}):
            spec = importlib.util.spec_from_file_location('review_output', ROOT / 'docker/operations/review-output.py')
            review = importlib.util.module_from_spec(spec)

            spec.loader.exec_module(review)

        for kind in ('parent', 'symlink', 'oversized', 'too-many'):
            with self.subTest(kind=kind):
                stream = io.BytesIO()

                with tarfile.open(fileobj=stream, mode='w') as archive:
                    for i in range(25 if kind == 'too-many' else 1):
                        entry = tarfile.TarInfo('../outside.json' if kind == 'parent' else f'capture-{i}.json')

                        if kind == 'symlink':
                            entry.type = tarfile.SYMTYPE
                            entry.linkname = '../outside'

                        if kind == 'oversized':
                            entry.size = 49 * 1024 * 1024

                        archive.addfile(entry, io.BytesIO(bytes(entry.size)))

                stream.seek(0)
                destination = self.root / kind

                destination.mkdir()

                with self.assertRaises(ValueError):
                    review.receive_capture(stream, destination)

                self.assertFalse((self.root / 'outside.json').exists())
                self.assertLessEqual(len(list(destination.iterdir())), 24)

    def test_atomic_replacement_keeps_a_complete_current_bundle_visible_to_readers(self):
        spec = importlib.util.spec_from_file_location('local_state', ROOT / 'docker/operations/local_state.py')
        state = importlib.util.module_from_spec(spec)

        spec.loader.exec_module(state)
        current = self.root / 'current'

        current.mkdir()
        (current / 'capture.json').write_text('old')
        pending = self.root / 'pending'

        pending.mkdir()
        (pending / 'capture.json').write_text('new')
        stopped = threading.Event()
        failures = []
        observations = []

        def read_current():
            while not stopped.is_set():
                try:
                    value = (current / 'capture.json').read_text()

                    observations.append(value)

                    if value not in ('old', 'new'):
                        failures.append(value)
                except OSError as error:
                    failures.append(str(error))

        reader = threading.Thread(target=read_current)

        reader.start()

        try:
            for _ in range(500):
                state.exchange_directories(staged_directory=pending, published_directory=current)
        finally:
            stopped.set()
            reader.join()

        self.assertEqual([], failures)
        self.assertTrue(observations)

    def test_killed_export_copy_is_recovered_without_accumulating_sibling_scratch(self):
        (self.root / 'pause-export').touch()
        export = self.root / 'kept'

        process = subprocess.Popen(
            ['python3', '-B', 'docker/operations/review-output.py'],
            cwd=self.root,
            env={
                **self.environment,
                'UI_REVIEW_KIND': 'welcome',
                'UI_REVIEW_CAPTURE_NAME': 'welcome',
                'UI_REVIEW_REQUESTED_DIRECTORY': str(export),
            },
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        self.addCleanup(self.stop, process)
        until = time.monotonic() + 10

        while not (self.root / 'export-copying').exists():
            if process.poll() is not None:
                self.fail(str(process.communicate()))

            if time.monotonic() >= until:
                self.fail('Export did not reach copy')

            time.sleep(0.01)

        process.kill()
        process.communicate(timeout=5)
        self.assertEqual(1, len(list(self.root.glob('.nmr-gui-review-*.pending'))))
        self.assertFalse((self.root / 'active').exists())
        (self.root / 'pause-export').unlink()
        result = self.review(f'UI_REVIEW_DIRECTORY={export}')

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual([], list(self.root.glob('.nmr-gui-review-*.pending')))
        self.assertTrue((export / 'welcome-capture.json').is_file())

    def test_unrecognized_empty_published_destinations_are_preserved(self):
        for state_directory in (self.root / 'tmp', self.state.parent, self.state):
            state_directory.mkdir(mode=0o700)

        for name in ('latest', 'failed'):
            with self.subTest(destination=name):
                destination = self.state / name

                destination.mkdir(mode=0o700)
                identity = destination.stat().st_ino

                if name == 'failed':
                    (self.root / 'fail').touch()

                result = self.review()

                self.assertNotEqual(0, result.returncode)
                self.assertEqual(identity, destination.stat().st_ino)
                self.assertEqual([], list(destination.iterdir()))
                self.assertIn('has no recognized owner and was preserved', result.stderr)

                if name == 'failed':
                    self.assertIn(f'Diagnostics: {self.state / ".pending/capture.log"}', result.stderr)
                    self.assertTrue((self.state / '.pending/capture.log').is_file())

                destination.rmdir()
                (self.root / 'fail').unlink(missing_ok=True)
                retry = self.review()

                self.assertEqual(0, retry.returncode, retry.stderr)
                self.assert_settled()

    def test_interrupted_owner_initialization_recovers_all_reserved_capture_slots(self):
        self.assertEqual(0, self.review().returncode)
        owner = b'nmr-gui-review-v1\n'

        for slot in ('capture', 'export'):
            for prefix_length in (0, 1, len(owner) - 1):
                with self.subTest(slot=slot, prefix_length=prefix_length):
                    export = self.root / f'kept-{prefix_length}'

                    stage = (
                        self.state / '.pending'
                        if slot == 'capture'
                        else self.root
                        / ('.nmr-gui-review-' + hashlib.sha256(export.name.encode()).hexdigest()[:20] + '.pending')
                    )

                    stage.mkdir(mode=0o700)
                    (stage / '.owner').write_bytes(owner[:prefix_length])
                    result = self.review(*([f'UI_REVIEW_DIRECTORY={export}'] if slot == 'export' else []))

                    self.assertEqual(0, result.returncode, result.stderr)
                    self.assertFalse(stage.exists())
                    self.assert_settled()

                    if slot == 'export':
                        self.assertTrue((export / 'welcome-capture.json').is_file())

        for destination_name in ('latest', 'failed'):
            with self.subTest(published=destination_name):
                destination = self.state / destination_name

                destination.mkdir(mode=0o700, exist_ok=True)
                (destination / '.owner').write_bytes(owner[:4])
                (destination / 'keep').write_text('preserve')

                if destination_name == 'failed':
                    (self.root / 'fail').touch()

                result = self.review()

                self.assertNotEqual(0, result.returncode)
                self.assertIn('has no recognized owner', result.stderr)
                self.assertEqual(owner[:4], (destination / '.owner').read_bytes())
                self.assertEqual('preserve', (destination / 'keep').read_text())
                shutil.rmtree(destination)
                (self.root / 'fail').unlink(missing_ok=True)
                self.assertEqual(0, self.review().returncode)
                self.assert_settled()

    def wait_active(self):
        until = time.monotonic() + 10

        while time.monotonic() < until:
            if (self.root / 'active').exists():
                return

            time.sleep(0.01)

        self.fail('Renderer did not start')

    def stop(self, process):
        if process.poll() is None:
            process.terminate()

        try:
            process.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate(timeout=5)


if __name__ == '__main__':
    unittest.main()
