"""Exercise the real Make host-tool entrypoints with an offline wheel fixture."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[2]

PIP = '''import os, pathlib, subprocess, sys
if (pathlib.Path(os.environ['FIXTURE_ROOT']) / 'install-fails').exists(): sys.exit(17)
python = sys.argv[sys.argv.index("--python") + 1]
code = r"""from pathlib import Path
import sysconfig
site = Path(sysconfig.get_path('purelib'))
(site / 'linux_idmap').mkdir(exist_ok=True)
(site / 'linux_idmap/__init__.py').write_text('fixture = True\\n')
metadata = site / 'linux_idmap-0.3.7.dist-info'
metadata.mkdir(exist_ok=True)
(metadata / 'METADATA').write_text('Name: linux-idmap\\nVersion: 0.3.7\\n')
"""
subprocess.run([python, '-c', code], check=True)
'''


class HostToolsLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()

        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)

        hooks = self.root / 'test-hooks'

        hooks.mkdir()
        (hooks / 'sitecustomize.py').symlink_to(ROOT / 'tests/integration/filesystem_faults.py')

        operations = self.root / 'docker/operations'

        operations.mkdir(parents=True)

        for name in ('host-tools.py', 'local_state.py', 'requirements.host.lock'):
            shutil.copyfile(ROOT / 'docker/operations' / name, operations / name)

        helper = operations / 'host-tools.py'

        helper.write_text(
            helper
            .read_text()
            .replace(
                'be510f6d23d345eeabdd3eec2599a3ca2df3cbc98c4afbe2631561ca12e744d7',
                hashlib.sha256(PIP.encode()).hexdigest(),
            )
        )

        (self.root / 'pip-fixture.py').write_text(PIP)

        (self.root / 'Makefile').write_text(
            f'SHELL := bash\n'
            f'HOST_TOOLS_RUN := python3 -B docker/operations/host-tools.py run\n'
            f'include {ROOT}/docker/operations/make/host-policy.mk\n'
        )

        binary = self.root / 'bin'

        binary.mkdir()
        (binary / 'curl').symlink_to(ROOT / 'tests/integration/fake-host-tools-curl.py')

        self.environment = {
            **os.environ,
            'PATH': f'{binary}:{os.environ["PATH"]}',
            'PYTHONPATH': str(hooks),
            'FIXTURE_ROOT': str(self.root),
            'PYTHONDONTWRITEBYTECODE': '1',
        }

    def command(self, *arguments):
        return subprocess.run(
            arguments,
            cwd=self.root,
            env=self.environment,
            capture_output=True,
            text=True,
            timeout=20,
            check=False
        )

    def prepare(self):
        return self.command('make', '--no-print-directory', 'host-tools/prepare')

    def start(self, *arguments):
        process = subprocess.Popen(
            arguments,
            cwd=self.root,
            env=self.environment,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True
        )

        self.addCleanup(self.stop, process)

        return process

    def stop(self, process):
        if process.poll() is None:
            process.terminate()

        try:
            process.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate(timeout=5)

    def wait_file(self, name):
        until = time.monotonic() + 10

        while time.monotonic() < until:
            if (self.root / name).exists():
                return

            time.sleep(0.01)

        self.fail(f'Fixture did not reach {name}')

    def assert_settled(self):
        self.assertEqual(
            ['.host-tools.lock', 'host-tools'],
            sorted(
                path.name
                for path in (self.root / 'tmp').iterdir()
            )
        )

        self.assertFalse((self.root / '.make').exists())

    def test_prepare_reuse_and_actual_consumer_need_no_housekeeping(self):
        result = self.prepare()

        self.assertEqual(0, result.returncode, result.stderr)
        self.assert_settled()

        for _ in range(3):
            self.assertEqual(0, self.prepare().returncode)

            result = self.command(
                'python3',
                '-B',
                'docker/operations/host-tools.py',
                'run',
                '-c',
                'import linux_idmap; print(linux_idmap.fixture)',
            )

            self.assertEqual(0, result.returncode, result.stderr)
            self.assertEqual('True', result.stdout.strip())
            self.assert_settled()

        self.assertEqual('download\n', (self.root / 'downloads').read_text())
        self.assertFalse((self.root / 'tmp/host-tools/pip.pyz').exists())

    def test_failed_refresh_preserves_previous_cache_and_next_prepare_recovers(self):
        self.assertEqual(0, self.prepare().returncode)
        marker = (self.root / 'tmp/host-tools/.ready').read_bytes()

        with (self.root / 'docker/operations/requirements.host.lock').open('a') as stream:
            stream.write('\n')

        (self.root / 'fail').touch()
        result = self.prepare()

        self.assertNotEqual(0, result.returncode)
        self.assert_settled()
        self.assertEqual(marker, (self.root / 'tmp/host-tools/.ready').read_bytes())
        (self.root / 'fail').unlink()
        self.assertEqual(0, self.prepare().returncode)
        self.assert_settled()
        self.assertNotEqual(marker, (self.root / 'tmp/host-tools/.ready').read_bytes())

    def test_cancelled_preparation_cleans_stage_and_next_invocation_succeeds(self):
        (self.root / 'pause').touch()
        process = self.start('python3', '-B', 'docker/operations/host-tools.py', 'prepare')

        self.wait_file('downloading')
        process.send_signal(signal.SIGTERM)
        (_, error) = process.communicate(timeout=10)

        self.assertEqual(143, process.returncode, error)
        self.assertEqual(['.host-tools.lock'], sorted(path.name for path in (self.root / 'tmp').iterdir()))
        (self.root / 'pause').unlink()
        self.assertEqual(0, self.prepare().returncode)
        self.assert_settled()

    def test_concurrent_preparations_download_once(self):
        (self.root / 'pause').touch()
        first = self.start('make', '--no-print-directory', 'host-tools/prepare')

        self.wait_file('downloading')
        second = self.start('make', '--no-print-directory', 'host-tools/prepare')

        (self.root / 'pause').unlink()

        for process in (first, second):
            (_, error) = process.communicate(timeout=20)

            self.assertEqual(0, process.returncode, error)

        self.assertEqual('download\n', (self.root / 'downloads').read_text())
        self.assert_settled()

    def test_live_consumer_prevents_cache_refresh(self):
        self.assertEqual(0, self.prepare().returncode)

        code = (
            'from pathlib import Path\n'
            'import time\n'
            'Path("reader-ready").touch()\n'
            'while not Path("release-reader").exists(): time.sleep(.01)\n'
        )

        reader = self.start('python3', '-B', 'docker/operations/host-tools.py', 'run', '-c', code)

        self.wait_file('reader-ready')

        with (self.root / 'docker/operations/requirements.host.lock').open('a') as stream:
            stream.write('\n')

        (self.root / 'pause').touch()
        (self.root / 'downloading').unlink()
        writer = self.start('make', '--no-print-directory', 'host-tools/prepare')

        # The held shared lease excludes preparation until the actual consumer exits.
        time.sleep(0.1)

        self.assertIsNone(writer.poll())
        self.assertFalse((self.root / 'downloading').exists())
        (self.root / 'release-reader').touch()
        self.assertEqual(0, reader.wait(timeout=10))
        self.wait_file('downloading')
        (self.root / 'pause').unlink()
        (_, error) = writer.communicate(timeout=20)

        self.assertEqual(0, writer.returncode, error)
        self.assert_settled()

    def test_interrupted_postpublication_cleanup_keeps_current_cache_usable(self):
        self.assertEqual(0, self.prepare().returncode)
        state = self.root / 'tmp'
        stage = state / '.host-tools-stage'

        stage.mkdir(mode=0o700)
        (stage / '.owner').write_text('nmr-gui-host-tools-v1\n')
        (stage / 'partial').write_text('discard')
        result = self.command('make', '--no-print-directory', 'guard-host-output-tools')

        self.assertEqual(0, result.returncode, result.stderr)
        self.assert_settled()
        self.assertEqual('download\n', (self.root / 'downloads').read_text())

    def test_conflicting_state_paths_preserve_outside_files(self):
        outside = self.root / 'outside'

        outside.mkdir()
        (outside / 'keep').write_text('preserve')

        for relative in ('tmp', 'tmp/host-tools', 'tmp/.host-tools-stage', 'tmp/.host-tools.lock'):
            for kind in ('symlink', 'file'):
                with self.subTest(path=relative, kind=kind):
                    state = self.root / 'tmp'

                    if state.exists() or state.is_symlink():
                        if state.is_symlink() or state.is_file():
                            state.unlink()
                        else:
                            shutil.rmtree(state)

                    path = self.root / relative

                    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)

                    if kind == 'symlink':
                        path.symlink_to(outside, target_is_directory=True)
                    else:
                        path.write_text('preserve')

                    result = self.prepare()

                    self.assertNotEqual(0, result.returncode)
                    self.assertEqual(['keep'], sorted(path.name for path in outside.iterdir()))
                    self.assertEqual('preserve', (outside / 'keep').read_text())

                    if kind == 'file':
                        self.assertEqual('preserve', path.read_text())

    def test_help_and_dry_run_leave_no_state(self):
        for arguments in (
            ('--file', str(ROOT / 'Makefile'), 'help'),
            ('-n', 'host-tools/prepare'),
        ):
            with self.subTest(arguments=arguments):
                result = self.command('make', '--no-print-directory', *arguments)

                self.assertEqual(0, result.returncode, result.stderr)
                self.assertFalse((self.root / 'tmp').exists())

    def test_unprepared_admission_does_not_create_state_or_acquire_dependencies(self):
        for operation in ('check', 'run'):
            result = self.command(
                'python3',
                '-B',
                'docker/operations/host-tools.py',
                operation,
                *(['-V'] if operation == 'run' else [])
            )

            self.assertEqual(2, result.returncode)
            self.assertIn('make host-tools/prepare', result.stderr)
            self.assertFalse((self.root / 'tmp').exists())
            self.assertFalse((self.root / 'downloads').exists())

        state = self.root / 'tmp'

        state.mkdir(mode=0o700)
        (state / 'other-owner').write_text('preserve')
        result = self.command('python3', '-B', 'docker/operations/host-tools.py', 'check')

        self.assertEqual(2, result.returncode)
        self.assertIn('make host-tools/prepare', result.stderr)
        self.assertEqual(['other-owner'], [entry.name for entry in state.iterdir()])

    def test_interrupted_initial_owner_write_recovers_but_foreign_stage_survives(self):
        self.assertEqual(0, self.prepare().returncode)
        stage = self.root / 'tmp/.host-tools-stage'
        token = b'nmr-gui-host-tools-v1\n'

        for prefix_length in range(len(token)):
            with self.subTest(prefix_length=prefix_length):
                stage.mkdir(mode=0o700)
                (stage / '.owner').write_bytes(token[:prefix_length])
                result = self.prepare()

                self.assertEqual(0, result.returncode, result.stderr)
                self.assertFalse(stage.exists())

        for (marker_bytes, payload) in ((b'foreign', False), (token[:4], True)):
            stage.mkdir(mode=0o700)
            (stage / '.owner').write_bytes(marker_bytes)

            if payload:
                (stage / 'keep').write_text('preserve')

            result = self.prepare()

            self.assertNotEqual(0, result.returncode)
            self.assertIn('has no recognized owner', result.stderr)
            self.assertEqual(marker_bytes, (stage / '.owner').read_bytes())

            if payload:
                self.assertEqual('preserve', (stage / 'keep').read_text())

            shutil.rmtree(stage)

        self.assertEqual('download\n', (self.root / 'downloads').read_text())

        published_marker = self.root / 'tmp/host-tools/.owner'

        for marker_bytes in (b'', token[:4], b'foreign'):
            published_marker.write_bytes(marker_bytes)
            result = self.prepare()

            self.assertNotEqual(0, result.returncode)
            self.assertIn('has no recognized owner', result.stderr)
            self.assertEqual(marker_bytes, published_marker.read_bytes())

        published_marker.write_bytes(token)
        self.assertEqual(0, self.prepare().returncode)

    def test_writable_state_and_nonprivate_or_linked_leases_are_preserved(self):
        self.assertEqual(0, self.prepare().returncode)
        state = self.root / 'tmp'
        stage = state / '.host-tools-stage'

        for (path, modes, rejection) in (
            (state, (0o720, 0o702), 'allows another operator'),
            (state / 'host-tools', (0o720, 0o702), 'allows another operator'),
            (stage, (0o720, 0o702), 'allows another operator'),
            (state / '.host-tools.lock', (0o640, 0o602), 'private operator-owned file'),
        ):
            if path == stage:
                stage.mkdir(mode=0o700)
                (stage / '.owner').write_text('nmr-gui-host-tools-v1\n')

            original_mode = path.stat().st_mode & 0o777

            for mode in modes:
                with self.subTest(path=path.name, mode=oct(mode)):
                    identity = path.stat().st_ino

                    path.chmod(mode)

                    try:
                        result = self.prepare()

                        self.assertNotEqual(0, result.returncode)
                        self.assertIn(rejection, result.stderr)
                        self.assertIn(str(path), result.stderr)
                        self.assertRegex(result.stderr, r'(?i)(rerun|retry).*command')
                        self.assertEqual(identity, path.stat().st_ino)
                    finally:
                        path.chmod(original_mode)

        linked_lease = self.root / 'unrelated-lease-link'

        linked_lease.hardlink_to(state / '.host-tools.lock')
        lease_identity = linked_lease.stat().st_ino
        result = self.prepare()

        self.assertNotEqual(0, result.returncode)
        self.assertIn('private operator-owned file', result.stderr)
        self.assertEqual(lease_identity, linked_lease.stat().st_ino)
        self.assertEqual(2, linked_lease.stat().st_nlink)
        self.assertEqual('download\n', (self.root / 'downloads').read_text())
        linked_lease.unlink()
        self.assertEqual(0, self.prepare().returncode)
        self.assert_settled()

    def test_hash_and_install_failure_never_publish_partial_cache(self):
        for failure in ('corrupt', 'install-fails'):
            with self.subTest(failure=failure):
                (self.root / failure).touch()
                result = self.command('python3', '-B', 'docker/operations/host-tools.py', 'prepare')

                self.assertEqual(2 if failure == 'corrupt' else 17, result.returncode, result.stderr)
                self.assertFalse((self.root / 'tmp/host-tools').exists())
                self.assertFalse((self.root / 'tmp/.host-tools-stage').exists())
                (self.root / failure).unlink()

        self.assertEqual(0, self.prepare().returncode)
        self.assert_settled()

    def inject_cleanup_failure(self, name):
        (self.root / 'fault-rmtree').write_text(name)

    def test_cleanup_failure_preserves_primary_failure_and_reports_retained_path(self):
        self.inject_cleanup_failure('.host-tools-stage')
        (self.root / 'fail').touch()
        result = self.command('python3', '-B', 'docker/operations/host-tools.py', 'prepare')

        self.assertEqual(22, result.returncode, result.stderr)
        self.assertIn('cleanup failed', result.stderr)
        self.assertIn(str(self.root / 'tmp/.host-tools-stage'), result.stderr)
        self.assertTrue((self.root / 'tmp/.host-tools-stage/.owner').is_file())

    def test_cleanup_failure_after_publication_fails_and_next_normal_check_recovers(self):
        self.assertEqual(0, self.prepare().returncode)

        with (self.root / 'docker/operations/requirements.host.lock').open('a') as stream:
            stream.write('\n')

        self.inject_cleanup_failure('.host-tools-stage')
        result = self.command('python3', '-B', 'docker/operations/host-tools.py', 'prepare')

        self.assertEqual(2, result.returncode, result.stderr)
        self.assertTrue((self.root / 'tmp/.host-tools-stage/.owner').is_file())
        (self.root / 'fault-rmtree').unlink()
        result = self.command('make', '--no-print-directory', 'guard-host-output-tools')

        self.assertEqual(0, result.returncode, result.stderr)
        self.assert_settled()

    def test_cancellation_stops_a_descendant_after_its_leader_exits(self):
        (self.root / 'pause').touch()

        (self.root / 'descendant.py').write_text(
            'import os, signal, time\n'
            'from pathlib import Path\n'
            'signal.signal(signal.SIGTERM, signal.SIG_IGN)\n'
            'Path("descendant-ready").write_text(str(os.getpid()))\n'
            'with Path("tmp/.host-tools-stage/writer").open("wb") as stream:\n'
            '    while True:\n'
            '        stream.write(b"x"); stream.flush(); time.sleep(.01)\n'
        )

        process = self.start('python3', '-B', 'docker/operations/host-tools.py', 'prepare')

        self.wait_file('descendant-ready')
        child = int((self.root / 'descendant-ready').read_text())

        process.send_signal(signal.SIGTERM)
        (_, error) = process.communicate(timeout=15)

        self.assertEqual(143, process.returncode, error)
        stat = Path(f'/proc/{child}/stat')

        self.assertTrue(not stat.exists() or (stat.read_text().rsplit(')', 1)[1].split()[0] == 'Z'))
        self.assertFalse((self.root / 'tmp/.host-tools-stage').exists())

    def test_unretired_local_group_blocks_cleanup_then_recovers_automatically(self):
        self.assertEqual(0, self.prepare().returncode)
        holder = subprocess.Popen(['python3', '-c', 'import time; time.sleep(30)'], start_new_session=True)

        self.addCleanup(self.stop, holder)
        state = self.root / 'tmp'
        marker = state / f'.unretired-{holder.pid}'

        marker.touch(mode=0o600)
        stage = state / '.host-tools-stage'

        stage.mkdir(mode=0o700)
        (stage / '.owner').write_text('nmr-gui-host-tools-v1\n')
        (stage / 'keep').write_text('borrowed')

        for opaque in (False, True):
            with self.subTest(opaque=opaque):
                if opaque:
                    (self.root / 'opaque-process-stat').write_text(str(holder.pid))

                result = self.command('make', '--no-print-directory', 'guard-host-output-tools')

                self.assertNotEqual(0, result.returncode)
                self.assertIn('has not retired', result.stderr)
                self.assertTrue(marker.exists())
                self.assertEqual('borrowed', (stage / 'keep').read_text())

        holder.terminate()
        holder.wait(timeout=5)
        result = self.command('make', '--no-print-directory', 'guard-host-output-tools')

        self.assertEqual(0, result.returncode, result.stderr)
        self.assertFalse(marker.exists())
        self.assert_settled()
        self.assertEqual('download\n', (self.root / 'downloads').read_text())

    def test_malformed_recovery_records_preserve_inputs_and_explain_retry(self):
        self.assertEqual(0, self.prepare().returncode)

        for (suffix, content, mode) in (
            ('invalid', b'', 0o600),
            ('0', b'', 0o600),
            ('123', b'foreign', 0o600),
            ('123', b'', 0o644),
        ):
            with self.subTest(suffix=suffix, content=content, mode=mode):
                marker = self.root / 'tmp' / f'.unretired-{suffix}'

                marker.write_bytes(content)
                marker.chmod(mode)
                identity = marker.stat().st_ino
                result = self.command('make', '--no-print-directory', 'guard-host-output-tools')

                self.assertEqual(2, result.returncode)
                self.assertIn(str(marker), result.stderr)
                self.assertRegex(result.stderr, r'(?i)(rerun|retry).*command')
                self.assertEqual(identity, marker.stat().st_ino)
                self.assertEqual(content, marker.read_bytes())
                marker.unlink()

        self.assertEqual(0, self.command('make', '--no-print-directory', 'guard-host-output-tools').returncode)
        self.assert_settled()

    def test_concurrent_admissions_accept_a_record_retired_by_the_other_reader(self):
        self.assertEqual(0, self.prepare().returncode)
        absent_group = int(Path('/proc/sys/kernel/pid_max').read_text()) + 1
        marker = self.root / 'tmp' / f'.unretired-{absent_group}'

        marker.touch(mode=0o600)
        pause = self.root / 'pause-recovery-check'

        pause.touch()
        first = self.start('python3', '-B', 'docker/operations/host-tools.py', 'check')

        try:
            self.wait_file('recovery-check-paused')
            second = self.command('python3', '-B', 'docker/operations/host-tools.py', 'check')

            self.assertEqual(0, second.returncode, second.stderr)
            self.assertFalse(marker.exists())
        finally:
            pause.unlink(missing_ok=True)

        (_, error) = first.communicate(timeout=5)

        self.assertEqual(0, first.returncode, error)
        self.assert_settled()

    def test_unrecognized_empty_cache_is_preserved_without_network_work(self):
        cache = self.root / 'tmp/host-tools'

        cache.parent.mkdir(mode=0o700)
        cache.mkdir(mode=0o700)
        identity = cache.stat().st_ino
        result = self.prepare()

        self.assertNotEqual(0, result.returncode)
        self.assertIn('Host-tool state has no recognized owner and was preserved', result.stderr)
        self.assertEqual(identity, cache.stat().st_ino)
        self.assertEqual([], list(cache.iterdir()))
        self.assertFalse((self.root / 'downloads').exists())


if __name__ == '__main__':
    unittest.main()
