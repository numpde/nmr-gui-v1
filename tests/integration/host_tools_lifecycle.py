"""Exercise the real Make host-tool entrypoints with an offline wheel fixture."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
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
CURL = '''#!/usr/bin/env python3
import os, pathlib, shutil, subprocess, sys, time
root = pathlib.Path(os.environ['FIXTURE_ROOT'])
with (root / 'downloads').open('a') as stream: stream.write('download\\n')
(root / 'downloading').touch()
if (root / 'descendant.py').exists():
    subprocess.Popen([sys.executable, str(root / 'descendant.py')])
    while not (root / 'descendant-ready').exists(): time.sleep(.01)
while (root / 'pause').exists(): time.sleep(.01)
if (root / 'fail').exists(): sys.exit(22)
if (root / 'corrupt').exists():
    pathlib.Path(sys.argv[sys.argv.index('-o') + 1]).write_bytes(b'corrupt')
    sys.exit(0)
shutil.copyfile(root / 'pip-fixture.py', sys.argv[sys.argv.index('-o') + 1])
'''


class HostToolsLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        operations = self.root / 'docker/operations'
        operations.mkdir(parents=True)
        for name in ('host-tools.py', 'local_state.py', 'requirements.host.lock'):
            shutil.copyfile(ROOT / 'docker/operations' / name, operations / name)
        helper = operations / 'host-tools.py'
        helper.write_text(helper.read_text().replace(
            'be510f6d23d345eeabdd3eec2599a3ca2df3cbc98c4afbe2631561ca12e744d7',
            hashlib.sha256(PIP.encode()).hexdigest()))
        (self.root / 'pip-fixture.py').write_text(PIP)
        (self.root / 'Makefile').write_text(
            'SHELL := bash\nHOST_TOOLS_RUN := python3 -B docker/operations/host-tools.py run\n'
            f'include {ROOT}/docker/operations/make/host-policy.mk\n')
        binary = self.root / 'bin'
        binary.mkdir()
        (binary / 'curl').write_text(CURL)
        (binary / 'curl').chmod(0o700)
        self.environment = {**os.environ, 'PATH': f'{binary}:{os.environ["PATH"]}',
                            'FIXTURE_ROOT': str(self.root), 'PYTHONDONTWRITEBYTECODE': '1'}

    def command(self, *arguments):
        return subprocess.run(arguments, cwd=self.root, env=self.environment,
                              capture_output=True, text=True, timeout=20)

    def prepare(self):
        return self.command('make', '--no-print-directory', 'host-tools/prepare')

    def start(self, *arguments):
        process = subprocess.Popen(arguments, cwd=self.root, env=self.environment,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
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
            time.sleep(.01)
        self.fail(f'Fixture did not reach {name}')

    def assert_settled(self):
        self.assertEqual(['.host-tools.lock', 'host-tools'],
                         sorted(path.name for path in (self.root / 'tmp').iterdir()))
        self.assertFalse((self.root / '.make').exists())

    def test_prepare_reuse_and_actual_consumer_need_no_housekeeping(self):
        result = self.prepare()
        self.assertEqual(0, result.returncode, result.stderr)
        self.assert_settled()
        for _ in range(3):
            self.assertEqual(0, self.prepare().returncode)
            result = self.command('python3', '-B', 'docker/operations/host-tools.py', 'run',
                                  '-c', 'import linux_idmap; print(linux_idmap.fixture)')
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
        _, error = process.communicate(timeout=10)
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
            _, error = process.communicate(timeout=20)
            self.assertEqual(0, process.returncode, error)
        self.assertEqual('download\n', (self.root / 'downloads').read_text())
        self.assert_settled()

    def test_live_consumer_prevents_cache_refresh(self):
        self.assertEqual(0, self.prepare().returncode)
        code = ('from pathlib import Path\nimport time\n'
                'Path("reader-ready").touch()\n'
                'while not Path("release-reader").exists(): time.sleep(.01)\n')
        reader = self.start('python3', '-B', 'docker/operations/host-tools.py', 'run', '-c', code)
        self.wait_file('reader-ready')
        with (self.root / 'docker/operations/requirements.host.lock').open('a') as stream:
            stream.write('\n')
        (self.root / 'pause').touch()
        (self.root / 'downloading').unlink()
        writer = self.start('make', '--no-print-directory', 'host-tools/prepare')
        # The held shared lease excludes preparation until the actual consumer exits.
        time.sleep(.1)
        self.assertIsNone(writer.poll())
        self.assertFalse((self.root / 'downloading').exists())
        (self.root / 'release-reader').touch()
        self.assertEqual(0, reader.wait(timeout=10))
        self.wait_file('downloading')
        (self.root / 'pause').unlink()
        _, error = writer.communicate(timeout=20)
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
                        if state.is_symlink() or state.is_file(): state.unlink()
                        else: shutil.rmtree(state)
                    path = self.root / relative
                    path.parent.mkdir(parents=True, exist_ok=True)
                    if kind == 'symlink': path.symlink_to(outside, target_is_directory=True)
                    else: path.write_text('preserve')
                    result = self.prepare()
                    self.assertNotEqual(0, result.returncode)
                    self.assertEqual(['keep'], sorted(path.name for path in outside.iterdir()))
                    self.assertEqual('preserve', (outside / 'keep').read_text())
                    if kind == 'file': self.assertEqual('preserve', path.read_text())

    def test_help_and_dry_run_leave_no_state(self):
        result = self.command('make', '--no-print-directory', '-n', 'host-tools/prepare')
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertFalse((self.root / 'tmp').exists())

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
        helper = self.root / 'docker/operations/host-tools.py'
        helper.write_text(helper.read_text().replace('import shutil\n',
            'import shutil\n_original_remove = shutil.rmtree\n'
            'def _fault_remove(path):\n'
            f'    if Path(path).name == {name!r}: raise OSError("injected cleanup failure")\n'
            '    return _original_remove(path)\n'
            'shutil.rmtree = _fault_remove\n'))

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
        helper = self.root / 'docker/operations/host-tools.py'
        original = helper.read_text()
        self.inject_cleanup_failure('.host-tools-stage')
        result = self.command('python3', '-B', 'docker/operations/host-tools.py', 'prepare')
        self.assertEqual(2, result.returncode, result.stderr)
        self.assertTrue((self.root / 'tmp/.host-tools-stage/.owner').is_file())
        helper.write_text(original)
        result = self.command('make', '--no-print-directory', 'guard-host-output-tools')
        self.assertEqual(0, result.returncode, result.stderr)
        self.assert_settled()

    def test_cancellation_stops_a_descendant_after_its_leader_exits(self):
        (self.root / 'pause').touch()
        (self.root / 'descendant.py').write_text(
            'import os, signal, time\nfrom pathlib import Path\n'
            'signal.signal(signal.SIGTERM, signal.SIG_IGN)\n'
            'Path("descendant-ready").write_text(str(os.getpid()))\n'
            'with Path("tmp/.host-tools-stage/writer").open("wb") as stream:\n'
            '    while True:\n        stream.write(b"x"); stream.flush(); time.sleep(.01)\n')
        process = self.start('python3', '-B', 'docker/operations/host-tools.py', 'prepare')
        self.wait_file('descendant-ready')
        child = int((self.root / 'descendant-ready').read_text())
        process.send_signal(signal.SIGTERM)
        _, error = process.communicate(timeout=15)
        self.assertEqual(143, process.returncode, error)
        stat = Path(f'/proc/{child}/stat')
        self.assertTrue(not stat.exists() or stat.read_text().rsplit(')', 1)[1].split()[0] == 'Z')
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

    def test_unrecognized_empty_cache_is_preserved_without_network_work(self):
        cache = self.root / 'tmp/host-tools'
        cache.mkdir(parents=True)
        identity = cache.stat().st_ino
        result = self.prepare()
        self.assertNotEqual(0, result.returncode)
        self.assertEqual(identity, cache.stat().st_ino)
        self.assertEqual([], list(cache.iterdir()))
        self.assertFalse((self.root / 'downloads').exists())


if __name__ == '__main__':
    unittest.main()
