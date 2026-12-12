"""Exercise archive preparation and cache-independent consumers through Make."""

import hashlib
import os
from pathlib import Path
import shutil
import shlex
import signal
import subprocess
import tempfile
import time
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[2]


class HostToolsLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()

        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)

        operations = self.root / 'docker/operations'

        operations.mkdir(parents=True)
        shutil.copyfile(ROOT / 'docker/operations/host-tools.py', operations / 'host-tools-actual.py')
        shutil.copyfile(ROOT / 'docker/operations/local_state.py', operations / 'local_state.py')
        shutil.copyfile(ROOT / 'tests/integration/fake-host-tools-download.py', operations / 'host-tools.py')

        (self.root / 'Makefile').write_text(
            f'SHELL := bash\n'
            f'HOST_TOOLS := python3 -I -B docker/operations/host-tools.py\n'
            f'include {ROOT}/docker/operations/make/host-policy.mk\n'
        )

        self.environment = {**os.environ, 'FIXTURE_ROOT': str(self.root), 'PYTHONDONTWRITEBYTECODE': '1'}
        self.consumer = operations / 'host-output-identity.py'

        self.consumer.write_text('from linux_idmap.late import answer\n'
            'print(answer)\n')

        self.package('original')

    def package(self, answer):
        archive = self.root / 'fixture.whl'

        with zipfile.ZipFile(archive, 'w') as wheel:
            wheel.writestr('linux_idmap/__init__.py', '')
            wheel.writestr('linux_idmap/late.py', f'answer = {answer!r}\n')

        digest = hashlib.sha256(archive.read_bytes()).hexdigest()

        (self.root / 'docker/operations/requirements.host.lock').write_text(
            f'linux-idmap @ https://fixture.invalid/tool.whl \\\n'
            f'    --hash=sha256:{digest}\n'
        )

    def command(self, *arguments):
        return subprocess.run(
            arguments,
            cwd=self.root,
            env=self.environment,
            capture_output=True,
            text=True,
            timeout=15,
            check=False
        )

    def prepare(self):
        return self.command('make', '--no-print-directory', 'host-tools/prepare')

    def invoke(self):
        return self.command('python3', '-I', '-B', 'docker/operations/host-tools.py', 'identity')

    def wait_file(self, name):
        deadline = time.monotonic() + 10

        while not (self.root / name).exists():
            if time.monotonic() > deadline:
                self.fail(f'Fixture did not reach {name}')

            time.sleep(0.01)

    def settled(self):
        cache = self.root / 'tmp/host-tools'

        self.assertEqual(['.owner', 'linux-idmap.whl'], sorted(path.name for path in cache.iterdir()))

        return cache

    def test_explicit_prepare_reuses_verified_archive_without_installation(self):
        result = self.invoke()

        self.assertEqual(2, result.returncode)
        self.assertIn('host-tools/prepare', result.stderr)
        self.assertFalse((self.root / 'tmp').exists())
        result = self.prepare()

        self.assertEqual(0, result.returncode, result.stderr)

        for _ in range(3):
            self.assertEqual(0, self.prepare().returncode)
            result = self.invoke()

            self.assertEqual(0, result.returncode, result.stderr)
            self.assertEqual('original', result.stdout.strip())
            self.settled()

        self.assertEqual(1, len((self.root / 'downloads').read_text().splitlines()))

    def test_selected_owner_is_reused_from_an_unprepared_checkout(self):
        self.assertEqual(0, self.prepare().returncode)
        consumer = self.root / 'other checkout'
        consumer.mkdir()
        shutil.copyfile(self.root / 'Makefile', consumer / 'Makefile')
        entry = self.root / "docker/operations/owner entry's.py"
        entry.symlink_to(self.root / 'docker/operations/host-tools.py')
        owner = shlex.join(['python3', '-I', '-B', str(entry)])

        for target in ('guard-host-output-tools', 'host-tools/prepare'):
            with self.subTest(target=target):
                result = self.command('make', '--no-print-directory', '-C', str(consumer),
                                      f'HOST_TOOLS={owner}', target)
                self.assertEqual(0, result.returncode, result.stderr)

        self.assertFalse((consumer / 'tmp').exists())
        self.assertEqual(1, len((self.root / 'downloads').read_text().splitlines()))
        self.settled()

    def test_failed_refresh_retains_old_complete_archive_and_retry_recovers(self):
        self.assertEqual(0, self.prepare().returncode)
        cache = self.settled()
        previous = (cache / 'linux-idmap.whl').read_bytes()

        self.package('updated')
        (self.root / 'download-fails').touch()
        result = self.prepare()

        self.assertEqual(2, result.returncode)
        self.assertEqual(previous, (cache / 'linux-idmap.whl').read_bytes())
        self.settled()
        (self.root / 'download-fails').unlink()
        self.assertEqual(0, self.prepare().returncode)
        self.assertEqual('updated', self.invoke().stdout.strip())
        self.settled()

    def test_unusable_pinned_update_is_not_published(self):
        self.assertEqual(0, self.prepare().returncode)
        cache = self.settled()
        previous = (cache / 'linux-idmap.whl').read_bytes()
        archive = self.root / 'fixture.whl'

        with zipfile.ZipFile(archive, 'w') as wheel:
            wheel.writestr('linux_idmap/__init__.py', '')
            wheel.writestr('linux_idmap/broken.py', 'raise RuntimeError("Unusable pinned tool")')

        digest = hashlib.sha256(archive.read_bytes()).hexdigest()

        (self.root / 'docker/operations/requirements.host.lock').write_text(
            f'linux-idmap @ https://fixture.invalid/tool.whl --hash=sha256:{digest}\n'
        )

        result = self.prepare()

        self.assertNotEqual(0, result.returncode)
        self.assertIn('Unusable pinned tool', result.stderr)
        self.assertEqual(previous, (cache / 'linux-idmap.whl').read_bytes())
        self.settled()

    def test_corrupt_download_is_never_published(self):
        (self.root / 'fixture.whl').write_bytes(b'incomplete archive')
        result = self.prepare()

        self.assertEqual(2, result.returncode)
        self.assertIn('pinned SHA-256', result.stderr)
        self.assertFalse((self.root / 'tmp/host-tools/linux-idmap.whl').exists())
        self.assertFalse((self.root / 'tmp/host-tools/.pending').exists())
        self.package('recovered')
        self.assertEqual(0, self.prepare().returncode)
        self.assertEqual('recovered', self.invoke().stdout.strip())

    def test_interrupted_download_recovers_with_the_same_prepare_command(self):
        (self.root / 'pause-download').touch()

        process = subprocess.Popen(
            ['make', '--no-print-directory', 'host-tools/prepare'],
            cwd=self.root,
            env=self.environment,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        try:
            self.wait_file('download-started')
            os.killpg(process.pid, signal.SIGKILL)
            process.communicate(timeout=5)
        finally:
            (self.root / 'pause-download').unlink(missing_ok=True)

            if process.poll() is None:
                os.killpg(process.pid, signal.SIGKILL)
                process.communicate(timeout=5)

        self.assertEqual(0, self.prepare().returncode)
        self.settled()

    def test_detached_consumer_is_independent_before_cache_replacement(self):
        self.assertEqual(0, self.prepare().returncode)
        (self.root / 'gate').touch()

        self.consumer.write_text(f'''
from pathlib import Path
import os,time
root=Path({str(self.root)!r})
if os.fork():
    while not (root/'ready').exists():time.sleep(.01)
    os._exit(0)
os.setsid()
if os.fork():os._exit(0)
os.closerange(0,1024)
(root/'ready').write_text(str(os.getpid()))
while (root/'gate').exists():time.sleep(.01)
from linux_idmap.late import answer
(root/'result').write_text(answer)
''')

        child = None

        try:
            result = self.invoke()

            self.assertEqual(0, result.returncode, result.stderr)
            self.wait_file('ready')
            child = os.pidfd_open(int((self.root / 'ready').read_text()))

            self.package('replacement')
            self.assertEqual(0, self.prepare().returncode)
            (self.settled() / 'linux-idmap.whl').unlink()
            (self.root / 'gate').unlink()
            self.wait_file('result')
            self.assertEqual('original', (self.root / 'result').read_text())
        finally:
            (self.root / 'gate').unlink(missing_ok=True)

            if child is not None:
                try:
                    signal.pidfd_send_signal(child, signal.SIGKILL)
                except ProcessLookupError:
                    pass

                os.close(child)

    def test_concurrent_prepare_and_consumer_share_one_complete_download(self):
        self.assertEqual(0, self.prepare().returncode)
        previous = (self.settled() / 'linux-idmap.whl').read_bytes()

        self.package('replacement')
        (self.root / 'pause-download').touch()
        processes = []

        try:
            for arguments in (
                ['make', '--no-print-directory', 'host-tools/prepare'],
                ['python3', '-I', '-B', 'docker/operations/host-tools.py', 'identity'],
                ['make', '--no-print-directory', 'host-tools/prepare'],
            ):
                processes.append(
                    subprocess.Popen(
                        arguments,
                        cwd=self.root,
                        env=self.environment,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        text=True,
                    )
                )

                self.wait_file('download-started')

            self.assertEqual(previous, (self.root / 'tmp/host-tools/linux-idmap.whl').read_bytes())
            self.assertTrue(all((process.poll() is None) for process in processes))
            (self.root / 'pause-download').unlink()

            for process in processes:
                (output, error) = process.communicate(timeout=10)

                self.assertEqual(0, process.returncode, error)

            self.assertEqual(2, len((self.root / 'downloads').read_text().splitlines()))
            self.assertEqual('replacement', self.invoke().stdout.strip())
            self.settled()
        finally:
            (self.root / 'pause-download').unlink(missing_ok=True)

            for process in processes:
                if process.poll() is None:
                    process.kill()

                process.communicate(timeout=10)

    def test_cache_files_reject_redirects_hardlinks_and_other_writers(self):
        self.assertEqual(0, self.prepare().returncode)
        cache = self.settled()
        original = (cache / 'linux-idmap.whl').read_bytes()
        outside = self.root / 'outside'

        outside.write_bytes(original)
        outside.chmod(0o600)

        for filename in ('.pending', 'linux-idmap.whl'):
            for form in ('symlink', 'hardlink', 'writable'):
                with self.subTest(filename=filename, form=form):
                    path = cache / filename

                    path.unlink(missing_ok=True)

                    if form == 'symlink':
                        path.symlink_to(outside)
                    elif form == 'hardlink':
                        os.link(outside, path)
                    else:
                        path.write_bytes(original)
                        path.chmod(0o666)

                    result = self.prepare()

                    self.assertEqual(2, result.returncode, result.stderr)
                    self.assertEqual(original, outside.read_bytes())
                    self.assertTrue(path.exists())
                    path.unlink()

            (cache / 'linux-idmap.whl').write_bytes(original)
            (cache / 'linux-idmap.whl').chmod(0o600)

        self.assertEqual(1, len((self.root / 'downloads').read_text().splitlines()))

    def test_foreign_cache_paths_are_preserved(self):
        cache = self.root / 'tmp/host-tools'

        cache.parent.mkdir(mode=0o700)
        outside = self.root / 'outside'

        outside.mkdir()
        (outside / 'keep').write_text('private')
        cache.symlink_to(outside, target_is_directory=True)
        result = self.prepare()

        self.assertEqual(2, result.returncode)
        self.assertEqual('private', (outside / 'keep').read_text())
        self.assertFalse((self.root / 'downloads').exists())


if __name__ == '__main__':
    unittest.main()
