"""Qualify real capture failure, cancellation and recovery on the selected engine."""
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
    return docker('ps', '--no-trunc', '--quiet', '--filter', f'label=com.docker.compose.project={PROJECT}',
                  '--filter', f'label=com.docker.compose.service={service}')


def settled():
    assert not docker('ps', '--all', '--quiet', '--filter', f'label=com.docker.compose.project={PROJECT}')
    assert not docker('volume', 'ls', '--quiet', '--filter', f'label=com.docker.compose.project={PROJECT}')
    assert not (STATE / '.pending').exists()


def communicate(process, seconds):
    try:
        return process.communicate(timeout=seconds)
    except subprocess.TimeoutExpired:
        try: os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError: pass
        try: process.communicate(timeout=20)
        except subprocess.TimeoutExpired:
            try: os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError: pass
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
            environment.update(NMR_GUI_NATIVE_DOCKER=shutil.which('docker'),
                               NMR_GUI_LOST_REPLY_FLAG=str(flag), PATH=f'{root}/bin:{environment["PATH"]}')
        started = time.monotonic()
        process = subprocess.Popen(COMMAND, cwd=ROOT, env=environment, start_new_session=True,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            until = time.monotonic() + 60
            while not active('capture'):
                if process.poll() is not None:
                    raise AssertionError(f'Capture ended before {kind}: {process.communicate()}')
                if time.monotonic() >= until:
                    raise AssertionError(f'Capture did not start for {kind}')
                time.sleep(.05)
            if kind == 'cancel':
                os.killpg(process.pid, signal.SIGTERM)
            elif kind == 'lost-reply':
                flag.touch()
            else:
                store = active('output-store')
                assert store
                operation = ('const fd=fs.openSync("/output/limit.png","wx"); '
                             'try { for(;;) count+=fs.writeSync(fd,Buffer.alloc(1024*1024)); } '
                             'catch(e) { if(e.code!=="ENOSPC") throw e; } finally { fs.closeSync(fd); } '
                             'if(count>48*1024*1024||count<45*1024*1024) throw Error("Unexpected byte bound "+count);'
                             if kind == 'bytes' else
                             'try { for(;;count++) fs.writeFileSync("/output/limit-"+count+".png","",{flag:"wx"}); } '
                             'catch(e) { if(e.code!=="ENOSPC") throw e; } '
                             'if(count>23||count<1) throw Error("Unexpected inode bound "+count);')
                code = ('const fs=require("node:fs"); let count=0; ' + operation
                        + ' console.log(JSON.stringify({limit:"' + kind + '",atENOSPC:count}));')
                print(docker('exec', store, 'node', '-e', code), flush=True)
            output, error = communicate(process, 90)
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
            retry = subprocess.Popen(COMMAND, cwd=ROOT, start_new_session=True,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            retry_output, retry_error = communicate(retry, 90)
            assert retry.returncode == 0, (kind, retry_output, retry_error)
            assert not retry_error, retry_error
            settled()
            assert not (STATE / 'failed').exists()
            files = [path for path in STATE.rglob('*') if path.is_file()]
            print(json.dumps({'case':kind, 'failureStatus':status,
                              'failureSeconds':round(failed_seconds,3),
                              'retrySeconds':round(time.monotonic()-retry_started,3),
                              'commands':2,'prompts':0,'manualCleanup':0,
                              'retainedFiles':len(files),'retainedBytes':sum(path.stat().st_size for path in files)}), flush=True)
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                try: process.communicate(timeout=20)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.communicate(timeout=5)


if __name__ == '__main__':
    if not os.environ.get('NMR_GUI_DOCKER_ENDPOINT_ID'):
        raise SystemExit('Run make tests/review-output DOCKER_CONTEXT=<local context>')
    for kind in ('cancel', 'bytes', 'inodes', 'lost-reply'):
        run_case(kind)
