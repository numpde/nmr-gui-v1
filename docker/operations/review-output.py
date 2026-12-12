#!/usr/bin/env python3
"""Own bounded UI capture output through retirement and atomic publication."""

import hashlib
import json
import os
from pathlib import Path
import re
import resource
import shutil
import signal
import subprocess
import uuid
import sys
import tarfile
from typing import BinaryIO, NamedTuple

from local_state import (
    OWNER_CONFLICT_RECOVERY,
    OperationCancelledError,
    cancel_operation,
    directory_lease,
    exchange_directories,
    owned_directory,
    publish_new_directory,
    recognized_owner,
)

ROOT = Path(__file__).resolve().parents[2]
OWNER = 'nmr-gui-review-v1\n'
LOG_BYTES = 1024 * 1024
CAPTURE_BYTES = 64 * 1024 * 1024
CAPTURE_FILES = 32
TRANSFER_BYTES = 48 * 1024 * 1024
TRANSFER_ENTRIES = 24
RETAINED_DIAGNOSTICS = frozenset({'.owner', 'create.log', 'store.log', 'capture.log', 'export.log', 'retire.log'})
REVIEW_ROOT_LABEL = 'io.github.numpde.nmr-gui.review.root'
REVIEW_KIND_LABEL = 'io.github.numpde.nmr-gui.review.kind'


class CaptureOutcome(NamedTuple):
    """Keep capture failure distinct from unresolved consumer retirement."""

    status: int
    failure: str | None
    retirement_status: int


class BoundedArchiveStream:
    """Bound archive headers as well as extracted file payloads."""

    def __init__(self, archive_stream: BinaryIO) -> None:
        self.archive_stream = archive_stream
        self.remaining_bytes = CAPTURE_BYTES

    def read(self, requested_bytes: int) -> bytes:
        archive_chunk = self.archive_stream.read(min(requested_bytes, self.remaining_bytes + 1))
        self.remaining_bytes -= len(archive_chunk)

        if not (self.remaining_bytes >= 0):
            raise ValueError('Review archive exceeded its transfer bound')

        return archive_chunk


def owned_capture(capture_directory: Path, *, transient: bool = False) -> bool:
    """Require ownership for published bundles, including empty destinations."""

    if not capture_directory.exists() and not capture_directory.is_symlink():
        return False

    owned_directory(capture_directory)

    if not recognized_owner(capture_directory, owner_text=OWNER, transient=transient):
        raise ValueError(f'Review output has no recognized owner and was preserved: {capture_directory}. {OWNER_CONFLICT_RECOVERY}')

    return True


def remove_capture(capture_directory: Path, *, transient: bool = False) -> None:
    """Remove only an admitted bundle or a reserved retired scratch slot."""

    if owned_capture(capture_directory, transient=transient):
        shutil.rmtree(capture_directory)


def publish_capture(*, pending_directory: Path, destination_directory: Path) -> None:
    """Keep a complete current bundle available while replacing it."""

    if owned_capture(destination_directory):
        exchange_directories(staged_directory=pending_directory, published_directory=destination_directory)
        remove_capture(pending_directory)
    else:
        publish_new_directory(staged_directory=pending_directory, published_directory=destination_directory)


def capture_size(capture_directory: Path) -> None:
    """Admit the final bundle before publishing it as a complete result."""
    capture_files = []

    for capture_path in capture_directory.rglob('*'):
        if not (not capture_path.is_symlink() and (capture_path.is_file() or capture_path.is_dir())):
            raise ValueError(f'Review produced an unsupported filesystem entry: {capture_path}')

        if capture_path.is_file():
            capture_files.append(capture_path)

    if not ((len(capture_files) <= CAPTURE_FILES) and (sum(p.stat().st_size for p in capture_files) <= CAPTURE_BYTES)):
        raise ValueError('Review capture exceeded its 32-file or 64 MiB bound')


def client(arguments: list[str], log_stream, *, environment=None, receive=None, retain_lease: bool = False) -> int:
    """Bound client diagnostics; Docker owns workload lifetime, not this client."""

    with subprocess.Popen(
        arguments,
        stdout=subprocess.PIPE if receive else log_stream,
        stderr=log_stream,
        env=environment,
        # Creation must finish before a successor can recover its resources.
        close_fds=not retain_lease,
        preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (LOG_BYTES, LOG_BYTES)),
    ) as process:
        try:
            if receive:
                receive(process.stdout)
                process.stdout.close()

            status = process.wait()
        finally:
            if process.poll() is None:
                process.kill()
                process.wait()

    return status if status >= 0 else 128 - status


def docker_lines(*arguments: str) -> list[str]:
    result = subprocess.run(['docker', *arguments], capture_output=True, text=True, check=False)

    if result.returncode:
        raise ValueError(f'Docker {arguments[0]} failed: {result.stderr.strip()}')

    return result.stdout.splitlines()


def resources(resource: str, kind: str, *, project: str | None = None, service: str | None = None) -> list[str]:
    arguments = ['ps', '--all', '--quiet', '--no-trunc'] if resource == 'container' else ['volume', 'ls', '--quiet']

    for (key, value) in (
        (REVIEW_ROOT_LABEL, str(ROOT)),
        (REVIEW_KIND_LABEL, kind),
        ('com.docker.compose.project', project),
        ('com.docker.compose.service', service),
    ):
        if value is not None:
            arguments.extend(['--filter', f'label={key}={value}'])

    return docker_lines(*arguments)


def retire(capture_directory: Path, kind: str) -> int:
    """Retire exact native resources, including stopped uncertain creations."""

    with (capture_directory / 'retire.log').open('wb') as log:
        for resource in ('container', 'volume'):
            for identity in resources(resource, kind):
                arguments = (
                    ['docker', 'rm', '--force', identity]
                    if resource == 'container'
                    else ['docker', 'volume', 'rm', identity]
                )

                status = client(arguments, log)

                if identity in resources(resource, kind):
                    return status or 2

    return 0


def produce(capture_directory: Path, environment: dict[str, str]) -> tuple[int, str | None]:
    """Create stopped resources first; only this owner can start their IDs."""
    kind = environment['UI_REVIEW_KIND']

    with (capture_directory / 'create.log').open('wb') as log:
        status = client(
            [
                'make',
                '--no-print-directory',
                '_ui-review/create',
                f'UI_REVIEW_KIND={kind}',
                f'UI_REVIEW_NAME={environment["UI_REVIEW_CAPTURE_NAME"]}',
            ],
            log,
            environment=environment,
            retain_lease=True,
        )

    if status:
        return (status, None)

    identities = {}

    for service in ('capture', 'output-store'):
        matches = resources('container', kind, project=environment['UI_REVIEW_PROJECT'], service=service)

        if len(matches) != 1:
            raise ValueError(f'Review must create one stopped {service} container, found {matches}')

        identities[service] = matches[0]

    with (capture_directory / 'store.log').open('wb') as log:
        status = client(['docker', 'start', identities['output-store']], log)

    if status:
        return (status, None)

    with (capture_directory / 'capture.log').open('wb') as log:
        capture_status = client(['docker', 'start', '--attach', identities['capture']], log)

    return (capture_status, identities['output-store'])


def export_capture(capture_directory: Path, store: str) -> int:
    with (capture_directory / 'export.log').open('wb') as log:
        return client(
            ['docker', 'exec', store, 'tar', '-C', '/output', '-cf', '-', '.'],
            log,
            receive=lambda stream: receive_capture(stream, capture_directory),
        )


def receive_capture(archive_stream: BinaryIO, capture_directory: Path) -> None:
    """Extract only bounded regular capture files without filesystem redirects."""
    entry_count = 0
    payload_bytes = 0

    with tarfile.open(fileobj=BoundedArchiveStream(archive_stream), mode='r|') as archive:
        for member in archive:
            archive_path = Path(member.name)

            if (archive_path == Path('.')) and member.isdir():
                continue

            entry_count += 1
            payload_bytes += member.size

            if not ((entry_count <= TRANSFER_ENTRIES) and (payload_bytes <= TRANSFER_BYTES)):
                raise ValueError('Review transfer exceeded its file or byte bound')

            if not (
                not archive_path.is_absolute() and
                all(
                    (re.fullmatch(r'[A-Za-z0-9_.-]+', component) and not component.startswith('.'))
                    for component in archive_path.parts
                )
            ):
                raise ValueError(f'Review transfer contains an unsafe path: {member.name}')

            capture_path = capture_directory / archive_path

            if member.isdir():
                capture_path.mkdir(mode=0o700, parents=True, exist_ok=True)
            elif member.isfile() and (archive_path.suffix in ('.png', '.json')):
                capture_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)

                with capture_path.open('xb') as capture_file, archive.extractfile(member) as member_stream:
                    remaining_bytes = member.size

                    while remaining_bytes:
                        archive_chunk = member_stream.read(min(remaining_bytes, 65536))

                        if not archive_chunk:
                            raise ValueError('Review transfer ended before its declared file size')

                        capture_file.write(archive_chunk)
                        remaining_bytes -= len(archive_chunk)
            else:
                raise ValueError(f'Review transfer contains an unsupported entry: {member.name}')


def retained_export(*, capture_directory: Path | None, export_directory: Path) -> None:
    """Recover a reserved sibling stage before preflight or retained publication."""
    export_parent = owned_directory(export_directory.parent)

    export_stage = export_parent / (
        '.nmr-gui-review-' + hashlib.sha256(export_directory.name.encode()).hexdigest()[:20] + '.pending'
    )

    with directory_lease(export_parent):
        remove_capture(export_stage, transient=True)

        if not (not export_directory.exists() and not export_directory.is_symlink()):
            raise ValueError(f'Explicit review export already exists and was preserved: {export_directory}. Rerun with UI_REVIEW_DIRECTORY set to an unused destination')

        if capture_directory is None:
            return

        export_stage.mkdir(mode=0o700)
        (export_stage / '.owner').write_text(OWNER)

        try:
            shutil.copytree(
                capture_directory,
                export_stage,
                dirs_exist_ok=True,
                ignore=shutil.ignore_patterns('.owner')
            )

            publish_new_directory(staged_directory=export_stage, published_directory=export_directory)
        finally:
            remove_capture(export_stage, transient=True)


def capture_attempt(*, capture_directory: Path, manifest_path: Path, environment: dict[str, str]) -> CaptureOutcome:
    """Retire every capture attempt while preserving its primary failure."""
    capture_status = 0
    capture_failure = None

    try:
        (capture_status, store) = produce(capture_directory, environment)

        if store is not None:
            transfer_status = export_capture(capture_directory, store)
            capture_status = capture_status or transfer_status

        if (not capture_status) and not manifest_path.is_file():
            raise ValueError('Review completed without its capture manifest')

    except OperationCancelledError as capture_error:
        capture_status = capture_error.status
    except (OSError, ValueError, tarfile.TarError) as capture_error:
        capture_status = capture_status or getattr(capture_error, 'status', 2)
        capture_failure = str(capture_error)[:LOG_BYTES]
    finally:
        signal.signal(signal.SIGINT, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)

        try:
            retirement_status = retire(capture_directory, environment['UI_REVIEW_KIND'])
        except (OSError, ValueError) as retirement_error:
            print(f'Review retirement failed at {capture_directory}: {retirement_error}.', file=sys.stderr)
            retirement_status = 2

    return CaptureOutcome(capture_status, capture_failure, retirement_status)


def store_outcome(capture_directory: Path, outcome: CaptureOutcome) -> None:
    """Discard rejected payload only after retirement and keep its diagnostics."""

    if outcome.failure:
        for capture_path in capture_directory.iterdir():
            if capture_path.name not in RETAINED_DIAGNOSTICS:
                if capture_path.is_dir() and not capture_path.is_symlink():
                    shutil.rmtree(capture_path)
                else:
                    capture_path.unlink()

    (capture_directory / 'result.json').write_text(
        json.dumps({'status': outcome.status, 'error': outcome.failure}, ensure_ascii=False) + '\n'
    )


def main() -> int:
    kind = os.environ['UI_REVIEW_KIND']

    if not re.fullmatch(r'[a-z][a-z0-9-]*', kind):
        raise ValueError(f'Invalid review kind: {kind}')

    capture_contract = json.loads((ROOT / 'app/scripts/review-captures.json').read_text())

    if not isinstance(capture_contract, dict) or (kind not in capture_contract):
        raise ValueError(f'Unknown review kind: {kind}')

    capture_definition = capture_contract[kind]

    if (
        not isinstance(capture_definition, dict) or
        not all(
            (isinstance(capture_definition.get(field), str) and capture_definition[field])
            for field in ('script', 'defaultName', 'manifest')
        )
    ):
        raise ValueError(f'Invalid review definition: {kind}')

    if not re.fullmatch(r'[A-Za-z0-9_-]+\.mjs', capture_definition['script']):
        raise ValueError(f'Invalid review script: {kind}')

    name = os.environ.get('UI_REVIEW_CAPTURE_NAME') or capture_definition['defaultName']

    if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', name):
        raise ValueError('Capture name must be 1 to 64 letters, digits, underscores or hyphens')

    manifest_text = capture_definition['manifest'].replace('{name}', name)

    if (
        not manifest_text.endswith('.json') or
        not all(
            re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*', part)
            for part in manifest_text.split('/')
        )
    ):
        raise ValueError('Capture manifest must remain inside its output directory')

    manifest_relative = Path(manifest_text)

    root = owned_directory(ROOT / 'tmp/ui-review' / kind, owned_root=ROOT / 'tmp')
    requested = os.environ.get('UI_REVIEW_REQUESTED_DIRECTORY', '')
    export = Path(os.path.abspath(requested)) if requested else None

    if export is not None:
        owned_directory(export.parent)

    with directory_lease(root):
        pending = root / '.pending'
        latest = root / 'latest'
        failed = root / 'failed'

        environment = {
            **os.environ,
            'UI_REVIEW_ROOT': str(ROOT),
            'UI_REVIEW_CAPTURE_NAME': name,
            'UI_REVIEW_PROJECT': f'nmr-gui-review-{hashlib.sha256(os.fsencode(ROOT)).hexdigest()[:10]}-{kind}-{uuid.uuid4().hex[:12]}',
        }

        retirement_status = retire(root, kind)

        if not (retirement_status == 0):
            raise ValueError(f'Review retirement is unconfirmed, diagnostics at {root / "retire.log"}. Rerun the same review command to retry retirement')

        remove_capture(pending, transient=True)

        if export is not None:
            retained_export(capture_directory=None, export_directory=export)

        pending.mkdir(mode=0o700)
        (pending / '.owner').write_text(OWNER)
        manifest = pending / manifest_relative

        outcome = capture_attempt(capture_directory=pending, manifest_path=manifest, environment=environment)

        if outcome.retirement_status:
            print(
                f'Review retirement is unconfirmed, inputs retained at {pending}. Rerun the same review command to retry retirement.',
                file=sys.stderr,
            )

            return outcome.status or outcome.retirement_status

        try:
            store_outcome(pending, outcome)
            capture_size(pending)
        except (OSError, ValueError) as publication_error:
            if not outcome.status:
                raise

            print(f'Review diagnostics remain incomplete at {pending}: {publication_error}.', file=sys.stderr)

            return outcome.status

        if outcome.status:
            diagnostics_directory = pending

            try:
                publish_capture(pending_directory=pending, destination_directory=failed)
                diagnostics_directory = failed
            except (OSError, ValueError) as publish_error:
                print(f'Failed-capture cleanup is incomplete at {root}: {publish_error}.', file=sys.stderr)

                if not pending.exists():
                    diagnostics_directory = failed

            print(
                f'Review failed with status {outcome.status}. Diagnostics: {diagnostics_directory / "capture.log"}',
                file=sys.stderr,
            )

            return outcome.status

        if export is not None:
            retained_export(capture_directory=pending, export_directory=export)

        publish_capture(pending_directory=pending, destination_directory=latest)
        remove_capture(failed)
        print(f'Review capture: {export or latest}')

        return 0


if __name__ == '__main__':
    signal.signal(signal.SIGINT, cancel_operation)
    signal.signal(signal.SIGTERM, cancel_operation)

    try:
        status = main()
    except OperationCancelledError as error:
        status = error.status
    except (OSError, ValueError, KeyError) as error:
        print(f'Review output failed: {error}.', file=sys.stderr)
        status = 2

    sys.exit(status)
