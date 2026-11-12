"""Execute the API-owned disposable manifest through GUI-owned Compose receipts."""
from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys


def main() -> None:
    manifest_path = Path(sys.argv[1])
    operation = sys.argv[2]
    manifest = json.loads(manifest_path.read_text())
    owner = Path(__file__).resolve().parents[2]
    compose = ['bash', str(owner / 'docker/operations/owned-compose.sh'),
               '-p', manifest['project']]
    for source in manifest['compose_files']:
        compose.extend(['-f', source])
    for profile in manifest['profiles']:
        compose.extend(['--profile', profile])

    def execute(arguments: list[str]) -> None:
        subprocess.run([*compose, *arguments], check=True, timeout=600)

    def step(item: dict) -> None:
        if item['action'] == 'run':
            execute(['run', '--rm', '--no-deps', '-T', *item['services'], *item['argv']])
        elif item['action'] == 'up':
            execute(['up', '--detach', '--no-build', '--pull', 'never',
                     '--wait', '--wait-timeout', '120', *item['services']])
        else:
            raise ValueError(f"Unsupported API setup action: {item['action']!r}")

    if operation == 'setup':
        for item in manifest['setup']:
            step(item)
        step({'action': 'up', 'services': manifest['services']})
    elif operation == 'dispose':
        step(manifest['cleanup'])
    elif operation == 'compose':
        execute(sys.argv[3:])
    else:
        raise ValueError(f'Unsupported manifest operation: {operation!r}')


if __name__ == '__main__':
    main()
