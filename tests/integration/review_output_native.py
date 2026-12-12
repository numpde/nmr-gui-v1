"""Qualify real capture failure, cancellation and recovery on the selected engine."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
ROOT_LABEL = f'io.github.numpde.nmr-gui.review.root={ROOT}'
KIND_LABEL = 'io.github.numpde.nmr-gui.review.kind=welcome'
STATE = ROOT / 'tmp/ui-review/welcome'

# The public tests target owns the dependency lease for this complete workflow.
# Use the same capture owner without recursively acquiring its outer lease.
COMMAND = ['make', '--no-print-directory', '_ui-review/welcome']


def docker(*arguments):
    return subprocess.check_output(['docker', *arguments], text=True, timeout=20).strip()


def active(service):
    return docker(
        'ps',
        '--no-trunc',
        '--quiet',
        '--filter',
        f'label={ROOT_LABEL}',
        '--filter',
        f'label={KIND_LABEL}',
        '--filter',
        f'label=com.docker.compose.service={service}',
    )


def assert_retained_bounds(capture_root):
    """Check each published bundle after its final diagnostics are written."""

    for slot in ('latest', 'failed'):
        bundle = capture_root / slot

        if not bundle.exists():
            continue

        files = [path for path in bundle.rglob('*') if path.is_file()]

        assert len(files) <= 32, (bundle, len(files))
        assert sum(path.stat().st_size for path in files) <= (64 * 1024 * 1024), bundle


def settled():
    assert not docker('ps', '--all', '--quiet', '--filter', f'label={ROOT_LABEL}', '--filter', f'label={KIND_LABEL}')
    assert not docker('volume', 'ls', '--quiet', '--filter', f'label={ROOT_LABEL}', '--filter', f'label={KIND_LABEL}')
    assert not (STATE / '.pending').exists()
    assert_retained_bounds(STATE)


def assert_capture_identity(manifest_path: Path) -> None:
    """Tie native output to the actual checked-out source, including dirty bytes."""
    manifest = json.loads(manifest_path.read_text())
    expected_commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()

    assert manifest['baseCommit'] == expected_commit
    assert manifest['watchedDirectoryCount'] == 0
    assert manifest['sourceSha256']

    maintained_sources = (
        subprocess
        .check_output(
            ['git', 'ls-files', '--cached', '--others', '--exclude-standard', 'app/'],
            cwd=ROOT,
            text=True
        )
        .splitlines()
    )

    assert {
        str(Path(source).relative_to('app'))
        for source in maintained_sources
        if not any(
            part.startswith('.')
            for part in Path(source).relative_to('app').parts
        )
    } <= manifest['sourceSha256'].keys()

    for (relative_path, expected_hash) in manifest['sourceSha256'].items():
        source_path = (ROOT / 'app' / relative_path).resolve()

        assert source_path.is_relative_to(ROOT / 'app')
        assert hashlib.sha256(source_path.read_bytes()).hexdigest() == expected_hash, relative_path


def communicate(process, seconds):
    try:
        return process.communicate(timeout=seconds)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass

        try:
            process.communicate(timeout=20)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass

            process.communicate(timeout=5)

        raise


def run_case(kind):
    with tempfile.TemporaryDirectory(prefix='.native-review-', dir=ROOT / 'tmp') as temporary:
        root = Path(temporary)
        environment = dict(os.environ)
        flag = root / 'lose-reply'

        if kind == 'lost-reply':
            (root / 'bin').mkdir()
            (root / 'bin/docker').symlink_to(ROOT / 'tests/integration/faulting-docker-reply.py')

            environment.update(
                NMR_GUI_NATIVE_DOCKER=shutil.which('docker'),
                NMR_GUI_LOST_REPLY_FLAG=str(flag),
                PATH=f'{root}/bin:{environment["PATH"]}',
            )

        started = time.monotonic()

        process = subprocess.Popen(
            COMMAND,
            cwd=ROOT,
            env=environment,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        try:
            until = time.monotonic() + 60

            while not active('capture'):
                if process.poll() is not None:
                    raise AssertionError(f'Capture ended before {kind}: {process.communicate()}')

                if time.monotonic() >= until:
                    raise AssertionError(f'Capture did not start for {kind}')

                time.sleep(0.05)

            if kind == 'cancel':
                os.killpg(process.pid, signal.SIGTERM)
            elif kind == 'lost-reply':
                flag.touch()
            else:
                store = active('output-store')

                assert store

                operation = (
                    'const fd=fs.openSync("/output/limit.png","wx"); '
                    'try { for(;;) count+=fs.writeSync(fd,Buffer.alloc(1024*1024)); } '
                    'catch(e) { if(e.code!=="ENOSPC") throw e; } finally { fs.closeSync(fd); } '
                    'if(count>48*1024*1024||count<45*1024*1024) throw Error("Unexpected byte bound "+count);'
                    if kind == 'bytes'
                    else 'try { for(;;count++) fs.writeFileSync("/output/limit-"+count+".png","",{flag:"wx"}); } '
                    'catch(e) { if(e.code!=="ENOSPC") throw e; } '
                    'if(count>23||count<1) throw Error("Unexpected inode bound "+count);'
                )

                code = (
                    'const fs=require("node:fs"); let count=0; '
                    + operation
                    + ' console.log(JSON.stringify({limit:"'
                    + kind
                    + '",atENOSPC:count}));'
                )

                print(docker('exec', store, 'node', '-e', code), flush=True)

            (output, error) = communicate(process, 90)
            status = process.returncode if process.returncode >= 0 else 128 - process.returncode

            assert (status == 0) if kind == 'lost-reply' else (status != 0), (kind, output, error)
            settled()

            failed_seconds = time.monotonic() - started

            # Only the injected transport fault disappears. Recovery uses the ordinary command.
            flag.unlink(missing_ok=True)

            retry_started = time.monotonic()

            retry = subprocess.Popen(
                COMMAND,
                cwd=ROOT,
                start_new_session=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True
            )

            (retry_output, retry_error) = communicate(retry, 90)

            assert retry.returncode == 0, (kind, retry_output, retry_error)
            settled()
            assert not (STATE / 'failed').exists()
            assert_capture_identity(STATE / 'latest/welcome-capture.json')
            files = [path for path in STATE.rglob('*') if path.is_file()]

            print(
                json.dumps(
                    {
                        'case': kind,
                        'failureStatus': status,
                        'failureSeconds': round(failed_seconds, 3),
                        'retrySeconds': round(time.monotonic() - retry_started, 3),
                        'commands': 2,
                        'prompts': 0,
                        'manualCleanup': 0,
                        'retainedFiles': len(files),
                        'retainedBytes': sum(
                            path.stat().st_size
                            for path in files
                        ),
                    }
                ),
                flush=True,
            )
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)

                try:
                    process.communicate(timeout=20)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.communicate(timeout=5)


def killed_owner(operation):
    """A killed owner and delayed client cannot revive a removed container ID."""

    with tempfile.TemporaryDirectory(prefix='.native-owner-', dir=ROOT / 'tmp') as temporary:
        scratch = Path(temporary)

        (scratch / 'bin').mkdir()
        (scratch / 'bin/docker').symlink_to(ROOT / 'tests/integration/faulting-docker-reply.py')
        pause = scratch / 'pause'
        owner = scratch / 'owner'

        if operation != 'running':
            pause.touch()

        environment = {
            **os.environ,
            'NMR_GUI_NATIVE_DOCKER': shutil.which('docker'),
            'NMR_GUI_NATIVE_PAUSE_FLAG': str(pause),
            'NMR_GUI_NATIVE_PAUSE_OPERATION': operation,
            'NMR_GUI_NATIVE_OWNER_PID': str(owner),
            'PATH': f'{scratch}/bin:{os.environ["PATH"]}',
        }

        process = subprocess.Popen(
            COMMAND,
            cwd=ROOT,
            env=environment,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        try:
            deadline = time.monotonic() + 60
            ready = owner if operation == 'running' else Path(str(pause) + '.ready')

            while not ready.exists() or ((operation == 'running') and not active('capture')):
                if (process.poll() is not None) or (time.monotonic() >= deadline):
                    raise AssertionError(f'Owner did not reach {operation}: {process.poll()}')

                time.sleep(0.02)

            if operation == 'running':
                container = active('capture')

                # Two detached generations, no inherited descriptors, still inside Docker.
                child = 'require("node:fs").writeFileSync("/output/descendant.json","{}");setInterval(()=>{},1000)'

                intermediate = (
                    'require("node:child_process").spawn(process.execPath,["-e",'
                    + json.dumps(child)
                    + '],{detached:true,stdio:"ignore"}).unref()'
                )

                docker(
                    'exec',
                    container,
                    'node',
                    '-e',
                    'require("node:child_process").spawn(process.execPath,["-e",'
                    + json.dumps(intermediate)
                    + '],{detached:true,stdio:"ignore"}).unref();const t=setInterval(()=>{if(require("node:fs").existsSync("/output/descendant.json"))clearInterval(t)},10)',
                )

            descriptor = os.pidfd_open(int(ready.read_text()))

            try:
                signal.pidfd_send_signal(descriptor, signal.SIGKILL)
            finally:
                os.close(descriptor)

            (stdout, stderr) = communicate(process, 20)

            assert process.returncode != 0, (stdout, stderr)

            retry = subprocess.Popen(
                COMMAND,
                cwd=ROOT,
                start_new_session=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True
            )

            (stdout, stderr) = communicate(retry, 90)

            assert retry.returncode == 0, (stdout, stderr)
            settled()
            pause.unlink(missing_ok=True)

            if operation != 'running':
                reply = Path(str(pause) + '.reply')
                deadline = time.monotonic() + 10

                while not reply.exists():
                    assert time.monotonic() < deadline, operation
                    time.sleep(0.02)

                if operation == 'start --attach':
                    assert int(reply.read_text()) != 0, operation

                settled()

            assert_capture_identity(STATE / 'latest/welcome-capture.json')

            print(
                json.dumps({'case': 'owner-SIGKILL-' + operation, 'commands': 2, 'prompts': 0, 'manualCleanup': 0}),
                flush=True,
            )
        finally:
            pause.unlink(missing_ok=True)

            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                communicate(process, 20)


def public_client_lifetime(operation):
    """Creation retains the lease; an attached client must allow recovery."""
    public = ['make', '--no-print-directory', 'ui-review/welcome']

    with tempfile.TemporaryDirectory(prefix='.native-create-', dir=ROOT / 'tmp') as temporary:
        scratch = Path(temporary)

        (scratch / 'bin').mkdir()
        (scratch / 'bin/docker').symlink_to(ROOT / 'tests/integration/faulting-docker-reply.py')
        pause = scratch / 'pause'

        pause.touch()

        environment = {
            **os.environ,
            'NMR_GUI_NATIVE_DOCKER': shutil.which('docker'),
            'NMR_GUI_NATIVE_PAUSE_FLAG': str(pause),
            'NMR_GUI_NATIVE_PAUSE_OPERATION': operation,
            'NMR_GUI_NATIVE_OWNER_PID': str(scratch / 'owner'),
            'PATH': f'{scratch}/bin:{os.environ["PATH"]}',
        }

        first = subprocess.Popen(
            public,
            cwd=ROOT,
            env=environment,
            start_new_session=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        retry = None
        succeeded = False

        try:
            ready = Path(str(pause) + '.ready')
            deadline = time.monotonic() + 60

            while not ready.exists():
                assert (first.poll() is None) and (time.monotonic() < deadline), 'Creator did not pause'
                time.sleep(0.02)

            descriptor = os.pidfd_open(int((scratch / 'owner').read_text()))

            try:
                signal.pidfd_send_signal(descriptor, signal.SIGKILL)
            finally:
                os.close(descriptor)

            communicate(first, 20)
            assert first.returncode != 0

            # Exercise the same native lease used by every public capture.
            probe = subprocess.run(
                [
                    str(ROOT / 'docker/operations/with-local-docker-lock.py'),
                    'npm-deps',
                    '--timeout',
                    '0.25',
                    '--',
                    'python3',
                    '-c',
                    'pass',
                ],
                cwd=ROOT,
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )

            expected = 2 if operation == 'compose-create' else 0

            assert probe.returncode == expected, (operation, probe.returncode, probe.stdout, probe.stderr)

            retry = subprocess.Popen(
                public,
                cwd=ROOT,
                start_new_session=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True
            )

            if operation == 'compose-create':
                pause.unlink()

            (stdout, stderr) = communicate(retry, 90)

            assert retry.returncode == 0, (stdout, stderr)
            settled()
            pause.unlink(missing_ok=True)
            deadline = time.monotonic() + 10
            reply = Path(str(pause) + '.reply')

            while not reply.exists():
                assert time.monotonic() < deadline, operation
                time.sleep(0.02)

            assert (int(reply.read_text()) == 0) == (operation == 'compose-create'), reply.read_text()
            settled()
            succeeded = True

            print(
                json.dumps(
                    {
                        'case': 'public-owner-SIGKILL-' + operation,
                        'commands': 2,
                        'prompts': 0,
                        'manualCleanup': 0,
                        'remainingResources': 0,
                    }
                ),
                flush=True,
            )
        finally:
            pause.unlink(missing_ok=True)

            for process in (first, retry):
                if (process is not None) and (process.poll() is None):
                    os.killpg(process.pid, signal.SIGTERM)
                    communicate(process, 20)

            if not succeeded:
                recovery = subprocess.Popen(
                    public,
                    cwd=ROOT,
                    start_new_session=True,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True
                )

                (stdout, stderr) = communicate(recovery, 90)

                assert recovery.returncode == 0, (stdout, stderr)


def concurrent_captures() -> None:
    """Contend through public commands while the first native capture is active."""
    capture_processes = []
    started = time.monotonic()

    try:
        for capture_kind in ('welcome', 'references'):
            capture_process = subprocess.Popen(
                ['make', '--no-print-directory', f'ui-review/{capture_kind}'],
                cwd=ROOT,
                start_new_session=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
            )

            capture_processes.append(capture_process)

            if capture_kind == 'welcome':
                deadline = time.monotonic() + 60

                while not active('capture'):
                    if capture_process.poll() is not None:
                        raise AssertionError(f'First capture ended before contention: {capture_process.communicate()}')

                    if time.monotonic() >= deadline:
                        raise AssertionError('First capture did not become active')

                    time.sleep(0.05)

        for capture_process in capture_processes:
            (stdout, stderr) = communicate(capture_process, 150)

            assert capture_process.returncode == 0, (stdout, stderr)

        settled()
        retained_files = []

        for (capture_kind, manifest_name) in (
            ('welcome', 'welcome-capture.json'),
            ('references', 'round-01/capture.json'),
        ):
            capture_root = ROOT / 'tmp/ui-review' / capture_kind

            assert (capture_root / 'latest' / manifest_name).is_file()
            assert_capture_identity(capture_root / 'latest' / manifest_name)
            assert not (capture_root / '.pending').exists()
            assert not (capture_root / 'failed').exists()
            capture_files = [capture_path for capture_path in capture_root.rglob('*') if capture_path.is_file()]

            assert_retained_bounds(capture_root)
            retained_files.extend(capture_files)

        print(
            json.dumps(
                {
                    'case': 'concurrent-welcome-references',
                    'seconds': round(time.monotonic() - started, 3),
                    'commands': 2,
                    'prompts': 0,
                    'manualCleanup': 0,
                    'retainedFiles': len(retained_files),
                    'retainedBytes': sum(
                        capture_path.stat().st_size
                        for capture_path in retained_files
                    ),
                }
            ),
            flush=True,
        )
    finally:
        for capture_process in capture_processes:
            if capture_process.poll() is None:
                os.killpg(capture_process.pid, signal.SIGTERM)
                communicate(capture_process, 20)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)

    parser.add_argument('--concurrent', action='store_true', help='Qualify competing public capture commands')
    arguments = parser.parse_args()

    if not os.environ.get('NMR_GUI_DOCKER_ENDPOINT_ID'):
        raise SystemExit('Run make tests/review-output DOCKER_CONTEXT=<local context>')

    if arguments.concurrent:
        concurrent_captures()

        for operation in ('compose-create', 'start --attach'):
            public_client_lifetime(operation)
    else:
        for kind in ('cancel', 'bytes', 'inodes', 'lost-reply'):
            run_case(kind)

        for operation in ('running', 'start --attach', 'rm --force'):
            killed_owner(operation)
