"""Run the real cache owner with an offline, interruptible download transport."""

from pathlib import Path
import os
import runpy
import time
import urllib.request

root = Path(os.environ['FIXTURE_ROOT'])


def download(url, timeout):
    with (root / 'downloads').open('a') as calls:
        calls.write(url + '\n')

    if (root / 'download-fails').exists():
        raise OSError('Injected download failure')

    source = (root / 'fixture.whl').open('rb')

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *unused):
            source.close()

        def read(self, count):
            chunk = source.read(count)

            if (root / 'pause-download').exists():
                (root / 'download-started').touch()

                while (root / 'pause-download').exists():
                    time.sleep(0.01)

            return chunk

    return Response()


urllib.request.urlopen = download

runpy.run_path(str(Path(__file__).with_name('host-tools-actual.py')), run_name='__main__')
