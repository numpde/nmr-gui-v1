"""Falsify native lifetime ownership with detached processes and dead owners."""

from __future__ import annotations

import importlib.util
import errno
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('local_state', ROOT / 'docker/operations/local_state.py')
state = importlib.util.module_from_spec(spec)

spec.loader.exec_module(state)


def live(pid: int) -> bool:
    try:
        return (Path(f'/proc/{pid}/stat').read_text().rsplit(')', 1)[1].split()[0] != 'Z')
    except FileNotFoundError:
        return False


class LocalCommandLifetimeTests(unittest.TestCase):
    def setUp(self):
        state.owned_directory(ROOT / 'tmp')
        self.temporary = tempfile.TemporaryDirectory(dir=ROOT / 'tmp', prefix='lifetime-proof-')

        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.lock = self.root / '.lock'

        self.addCleanup(state.recover_consumers, self.root)

    def wait_file(self, path):
        deadline = time.monotonic() + 10

        while not path.exists():
            if time.monotonic() > deadline:
                self.fail(f'Consumer did not reach {path}')

            time.sleep(0.01)

    def detached(self, mode, leader_exits):
        target = self.root / f'{mode}.py'

        target.write_text(f'''
from pathlib import Path
import os, signal, time
root = Path({str(self.root)!r})
if os.fork():
    while not (root / 'ready').exists(): time.sleep(.01)
    {'os._exit(0)' if leader_exits else 'time.sleep(60)'}
os.setsid()
{'if os.fork(): os._exit(0)' if mode == 'double-fork' else ''}
os.closerange(0, 1024)
signal.signal(signal.SIGTERM, signal.SIG_IGN)
(root / 'ready').write_text(str(os.getpid()))
with (root / 'borrowed').open('w') as borrowed:
    borrowed.write('active')
    borrowed.flush()
    time.sleep(60)
    borrowed.write('unsafe-late-write')
''')

        return [sys.executable, '-I', str(target)]

    def test_leader_exit_cannot_release_inputs_while_detached_consumers_remain(self):
        for mode in ('setsid', 'double-fork'):
            with self.subTest(mode=mode):
                (self.root / 'ready').unlink(missing_ok=True)

                with state.file_lease(self.lock) as lease:
                    with self.assertRaises(state.CommandExecutionError) as caught:
                        state.invoke(self.detached(mode, True), lease)

                    self.assertTrue(caught.exception.retired)
                    self.assertFalse(live(int((self.root / 'ready').read_text())))

                self.assertEqual([], list(self.root.glob('.consumer-*')))

    def test_filesystem_lease_does_not_require_command_launch_capability(self):
        for exclusive in (False, True):
            with self.subTest(exclusive=exclusive):
                with patch.object(
                    state,
                    'delegated_cgroup',
                    side_effect=ValueError('Host has no command launch delegation')
                ):
                    with state.file_lease(self.lock, exclusive=exclusive) as lease:
                        self.assertEqual(self.lock.stat().st_ino, os.fstat(lease).st_ino)

                self.assertEqual([], list(self.root.glob('.consumer-*')))

    def test_shared_admission_preserves_live_owner_then_recovers_after_sigkill(self):
        arguments = self.detached('double-fork', False)

        owner_code = f'''
import sys
sys.path.insert(0, {str(ROOT / 'docker/operations')!r})
from local_state import file_lease, invoke
from pathlib import Path
with file_lease(Path({str(self.lock)!r}), exclusive=False) as lease:
    invoke({arguments!r}, lease)
'''

        owner = subprocess.Popen(
            [sys.executable, '-I', '-c', owner_code],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL
        )

        try:
            self.wait_file(self.root / 'ready')
            child = int((self.root / 'ready').read_text())

            with state.file_lease(self.lock, exclusive=False):
                self.assertTrue(live(child))
                self.assertEqual(1, len(list(self.root.glob('.consumer-*'))))

            owner.kill()
            owner.wait(timeout=5)
            self.assertTrue(live(child))

            with patch.object(
                state,
                'delegated_cgroup',
                side_effect=ValueError('Host has no command launch delegation')
            ):
                with state.file_lease(self.lock):
                    self.assertFalse(live(child))
                    (self.root / 'borrowed').unlink()

            self.assertEqual([], list(self.root.glob('.consumer-*')))
        finally:
            if owner.poll() is None:
                owner.kill()
                owner.wait(timeout=5)

            state.recover_consumers(self.root)

    def stop_owner(self, owner):
        if owner.poll() is None:
            owner.kill()
            owner.wait(timeout=5)

        (self.root / 'gate').unlink(missing_ok=True)

    def start_paused_owner(self, phase):
        (self.root / 'gate').touch()

        owner = subprocess.Popen(
            [sys.executable, '-I', '-B', str(ROOT / 'tests/integration/cgroup_fault_owner.py'), str(self.root), phase],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        self.addCleanup(self.stop_owner, owner)
        self.wait_file(self.root / 'paused')
        wrapper = int((self.root / 'paused').read_text())

        return (owner, wrapper)

    def test_sigkill_at_each_creation_boundary_recovers_before_input_reuse(self):
        for phase in (
            'record-created',
            'path-recorded',
            'group-created',
            'identity-recorded',
            'before-entry',
            'after-entry',
        ):
            with self.subTest(phase=phase):
                (self.root / 'paused').unlink(missing_ok=True)
                (owner, wrapper) = self.start_paused_owner(phase)

                try:
                    owner.kill()
                    owner.wait(timeout=5)

                    with state.file_lease(self.lock):
                        self.assertEqual([], list(self.root.glob('.consumer-*')))

                    (self.root / 'gate').unlink()
                    deadline = time.monotonic() + 5

                    while live(wrapper) and (time.monotonic() < deadline):
                        time.sleep(0.01)

                    self.assertFalse(live(wrapper))
                    self.assertFalse((self.root / 'started').exists())
                finally:
                    (self.root / 'gate').unlink(missing_ok=True)

                    if owner.poll() is None:
                        owner.kill()
                        owner.wait(timeout=5)

                    if (wrapper != owner.pid) and live(wrapper):
                        os.kill(wrapper, signal.SIGKILL)

                    state.recover_consumers(self.root)

    def test_late_entry_after_empty_observation_retries_kill_before_input_release(self):
        (owner, wrapper) = self.start_paused_owner('before-entry')

        owner.kill()
        owner.wait(timeout=5)
        observed_empty = state.cgroup_empty
        released = False

        def enter_after_observation(group):
            nonlocal released
            empty = observed_empty(group)

            if empty and (not released):
                released = True

                (self.root / 'gate').unlink()
                self.wait_file(self.root / 'started')

            return empty

        try:
            with patch.object(state, 'cgroup_empty', enter_after_observation):
                with state.file_lease(self.lock):
                    self.assertFalse(live(wrapper))

            self.assertTrue(released)
            self.assertEqual([], list(self.root.glob('.consumer-*')))
        finally:
            (self.root / 'gate').unlink(missing_ok=True)

            if live(wrapper):
                os.kill(wrapper, signal.SIGKILL)

            state.recover_consumers(self.root)

    def test_interrupted_creation_and_missing_native_group_recover_without_prompts(self):
        for path_recorded in (False, True):
            with self.subTest(path_recorded=path_recorded):
                record = self.root / ('.consumer-' + 'a' * 32)

                record.mkdir(mode=0o700)

                if path_recorded:
                    (record / 'cgroup').symlink_to(state.delegated_cgroup() / state.consumer_group_name(record))

                with state.file_lease(self.lock):
                    self.assertFalse(record.exists())

    def test_foreign_record_cannot_retire_an_unrelated_group_or_remove_inputs(self):
        record = self.root / ('.consumer-' + 'b' * 32)

        record.mkdir(mode=0o700)
        (record / 'cgroup').symlink_to(state.delegated_cgroup())
        (self.root / 'borrowed').write_text('preserved')

        try:
            with self.assertRaisesRegex(ValueError, 'Unrecognized command cgroup'):
                with state.file_lease(self.lock):
                    self.fail('Malformed record was admitted')

            self.assertEqual('preserved', (self.root / 'borrowed').read_text())
            self.assertTrue((record / 'cgroup').is_symlink())
        finally:
            (record / 'cgroup').unlink()
            record.rmdir()

    def test_failed_exclusive_creation_preserves_existing_cgroup(self):
        from types import SimpleNamespace

        token = 'c' * 32
        record = self.root / f'.consumer-{token}'
        group = state.delegated_cgroup() / state.consumer_group_name(record)

        group.mkdir(mode=0o700)
        identity = group.stat().st_ino

        try:
            with patch.object(state.uuid, 'uuid4', return_value=SimpleNamespace(hex=token)):
                with self.assertRaises(FileExistsError):
                    with state.consumer_cgroup(self.root):
                        self.fail('Existing cgroup admitted')

            self.assertEqual(identity, group.stat().st_ino)
            self.assertFalse(record.exists())
        finally:
            group.rmdir()

    def test_replaced_cgroup_identity_is_preserved_without_killing(self):
        record = self.root / ('.consumer-' + 'd' * 32)

        record.mkdir(mode=0o700)
        group = state.delegated_cgroup() / state.consumer_group_name(record)

        group.mkdir(mode=0o700)
        (record / 'cgroup').symlink_to(group)
        (record / 'identity-0-0').touch(mode=0o600)
        identity = group.stat().st_ino

        try:
            with self.assertRaisesRegex(ValueError, 'identity conflict'):
                with state.file_lease(self.lock):
                    self.fail('Replaced group admitted')

            self.assertEqual(identity, group.stat().st_ino)
            self.assertTrue(record.exists())
        finally:
            (record / 'identity-0-0').unlink()
            (record / 'cgroup').unlink()
            record.rmdir()
            group.rmdir()

    def test_sigkill_during_recovery_is_recovered_by_the_next_ordinary_admission(self):
        (self.root / 'borrowed').write_text('protected')
        (owner, wrapper) = self.start_paused_owner('after-entry')

        owner.kill()
        owner.wait(timeout=5)
        (self.root / 'paused').unlink()
        (recovery, _) = self.start_paused_owner('recover-after-kill')

        try:
            recovery.kill()
            recovery.wait(timeout=5)
            self.assertEqual('protected', (self.root / 'borrowed').read_text())
            self.assertEqual(1, len(list(self.root.glob('.consumer-*'))))

            with state.file_lease(self.lock):
                self.assertFalse(live(wrapper))
                self.assertEqual([], list(self.root.glob('.consumer-*')))
        finally:
            self.stop_owner(recovery)
            state.recover_consumers(self.root)

    def test_cleanup_failure_preserves_primary_status_and_next_admission_recovers(self):
        write_text = Path.write_text

        def fail_retirement(path, *arguments, **keywords):
            if (path.name == 'cgroup.kill') and (self.root / 'target-ran').exists():
                raise OSError('Injected native retirement failure')

            return write_text(path, *arguments, **keywords)

        with state.file_lease(self.lock) as lease:
            with patch.object(Path, 'write_text', fail_retirement):
                with self.assertRaises(OSError) as caught:
                    state.invoke(
                        [
                            sys.executable,
                            '-I',
                            '-c',
                            f'from pathlib import Path; Path({str(self.root / "target-ran")!r}).touch(); '
                            f'raise SystemExit(23)',
                        ],
                        lease,
                    )

                self.assertEqual(23, getattr(caught.exception, 'status', 2))
                self.assertFalse(caught.exception.retired)
                self.assertEqual(1, len(list(self.root.glob('.consumer-*'))))

        with state.file_lease(self.lock):
            self.assertEqual([], list(self.root.glob('.consumer-*')))

    def test_missing_subtree_kill_support_fails_before_launch_without_stranding_state(self):
        write_text = Path.write_text

        for cause in (errno.ENOENT, errno.EACCES, errno.EOPNOTSUPP):
            with self.subTest(cause=cause):

                def without_subtree_kill(path, *arguments, **keywords):
                    if path.name == 'cgroup.kill':
                        raise OSError(cause, os.strerror(cause))

                    return write_text(path, *arguments, **keywords)

                with patch.object(Path, 'write_text', without_subtree_kill):
                    with state.file_lease(self.lock) as lease:
                        with self.assertRaisesRegex(ValueError, 'require writable cgroup.kill'):
                            state.invoke([sys.executable, '-c', 'raise RuntimeError("must never start")'], lease)

                self.assertEqual(['.lock'], [path.name for path in self.root.iterdir()])

    def test_unavailable_delegation_fails_before_a_consumer_can_start(self):
        with patch.object(state, 'delegated_cgroup', side_effect=ValueError('delegation unavailable')):
            with self.assertRaisesRegex(ValueError, 'delegation unavailable'):
                with state.file_lease(self.lock) as lease:
                    state.invoke([sys.executable, '-c', 'raise RuntimeError("must never start")'], lease)

        self.assertEqual(['.lock'], [path.name for path in self.root.iterdir()])


if __name__ == '__main__':
    unittest.main()
