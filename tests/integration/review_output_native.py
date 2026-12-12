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
PROJECT = 'nmr-gui-ui-review'
STATE = ROOT / 'tmp/ui-review/welcome'

# The public tests target owns the dependency lease for this complete workflow.
# Use the same capture owner without recursively acquiring its outer lease.
COMMAND = ['make', '--no-print-directory', '_ui-review/welcome']


def docker(*arguments):
    return subprocess.check_output(['docker', *arguments], text=True).strip()


def active(service):
    return docker(
        'ps',
        '--no-trunc',
        '--quiet',
        '--filter',
        f'label=com.docker.compose.project={PROJECT}',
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
    assert not docker('ps', '--all', '--quiet', '--filter', f'label=com.docker.compose.project={PROJECT}')
    assert not docker('volume', 'ls', '--quiet', '--filter', f'label=com.docker.compose.project={PROJECT}')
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

            assert status != 0, (kind, output, error)

            if kind == 'lost-reply':
                assert (STATE / '.pending/capture.log').is_file()
                assert not docker('ps', '--all', '--quiet', '--filter', f'label=com.docker.compose.project={PROJECT}')
            else:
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
            assert not retry_error, retry_error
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
    else:
        for kind in ('cancel', 'bytes', 'inodes', 'lost-reply'):
            run_case(kind)
