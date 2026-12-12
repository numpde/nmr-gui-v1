#!/usr/bin/env python3
"""Model only the Docker operations exercised by the review output owner."""

import json
import os
from pathlib import Path
import shutil
import sys
import tarfile
import time

root = Path(os.environ['FIXTURE_ROOT'])
output = root / 'volume'
records = root / 'resources'

records.mkdir(exist_ok=True)
arguments = sys.argv[1:]
command = arguments[0]
active = root / 'active'
root_label = 'io.github.numpde.nmr-gui.review.root'
kind_label = 'io.github.numpde.nmr-gui.review.kind'


def matching(resource):
    filters = [arguments[i + 1].removeprefix('label=') for (i, value) in enumerate(arguments) if value == '--filter']

    for record in records.glob('*.json'):
        data = json.loads(record.read_text())

        if (
            (data['resource'] == resource) and
            all(
                (data['labels'].get(key) == value)
                for (key, value) in (
                    f.split('=', 1)
                    for f in filters
                )
            )
        ):
            print(record.stem)


if command == 'build':
    sys.exit(0)

if command == 'create':
    project = os.environ['UI_REVIEW_PROJECT']
    labels = {root_label: str(root), kind_label: os.environ['UI_REVIEW_KIND'], 'com.docker.compose.project': project}

    for service in ('capture', 'output-store', 'volume'):
        data = {
            'resource': 'volume' if service == 'volume' else 'container',
            'labels': {**labels, 'com.docker.compose.service': service},
            'name': os.environ['UI_REVIEW_CAPTURE_NAME'],
        }

        (records / f'{project}-{service}.json').write_text(json.dumps(data))

    sys.exit(0)

if command == 'ps':
    matching('container')
    sys.exit(0)

if arguments[:2] == ['volume', 'ls']:
    matching('volume')
    sys.exit(0)

if (command == 'rm') or (arguments[:2] == ['volume', 'rm']):
    if (root / 'retire-fails').exists():
        sys.exit(19)

    record = records / (arguments[-1] + '.json')
    data = json.loads(record.read_text())

    if data['labels']['com.docker.compose.service'] == 'capture':
        active.unlink(missing_ok=True)

    if data['resource'] == 'volume':
        shutil.rmtree(output, ignore_errors=True)

    record.unlink()
    sys.exit(0)

if command == 'exec':
    with tarfile.open(fileobj=sys.stdout.buffer, mode='w|') as archive:
        archive.add(output, arcname='.')

    sys.exit(0)

if command != 'start':
    sys.exit(99)

record = records / (arguments[-1] + '.json')

if not record.exists():
    sys.exit(1)

data = json.loads(record.read_text())

if data['labels']['com.docker.compose.service'] == 'output-store':
    sys.exit(0)

output.mkdir(exist_ok=True)
active.write_text(str(output))
name = data['name']
kind = data['labels'][kind_label]
definition = json.loads((root / 'app/scripts/review-captures.json').read_text())[kind]
manifest = output / definition['manifest'].format(name=name)
folder = manifest.parent

folder.mkdir(parents=True, exist_ok=True)
manifest.write_text(json.dumps({'fixture': True, 'name': name}))
(folder / (name + '.png')).write_bytes(b'fixture image')

if (root / 'bad-output').exists():
    (folder / 'zz-unsupported.txt').write_text('unsupported capture output')

if (root / 'verbose').exists():
    sys.stdout.write('x' * (2 * 1024 * 1024))
    sys.stdout.flush()

while (root / 'pause').exists() and active.exists():
    time.sleep(0.01)

if (root / 'fail').exists():
    sys.exit(7)
