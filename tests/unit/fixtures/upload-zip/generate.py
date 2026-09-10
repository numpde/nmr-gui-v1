"""Rebuild independent ZIP fixtures with Python's standard-library writer."""
from pathlib import Path
import io
import struct
import zipfile

root = Path(__file__).parent

class FixtureZipFile(zipfile.ZipFile):
    def writestr(self, name, data, **kwargs):
        if isinstance(name, str):
            info = zipfile.ZipInfo(name, (2020, 1, 2, 3, 4, 6))
            info.compress_type = self.compression
            if name.endswith('/'):
                info.external_attr = (0o40775 << 16) | 0x10
            name = info
        return super().writestr(name, data, **kwargs)

for name, compression in [('bad-crc.zip', zipfile.ZIP_STORED), ('bad-deflated-crc.zip', zipfile.ZIP_DEFLATED), ('bad-last-crc.zip', zipfile.ZIP_STORED)]:
    out = io.BytesIO()
    with FixtureZipFile(out, 'w', compression=compression) as z:
        if name == 'bad-last-crc.zip': z.writestr('good', b'good data')
        z.writestr('bad', b'original' * 1000)
    data = bytearray(out.getvalue())
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        entry = z.getinfo('bad')
    struct.pack_into('<I', data, entry.header_offset + 14, entry.CRC ^ 1)
    pos = data.find(b'PK\x01\x02')
    while pos >= 0:
        n, e, c = struct.unpack_from('<HHH', data, pos + 28)
        if data[pos+46:pos+46+n] == b'bad':
            struct.pack_into('<I', data, pos + 16, entry.CRC ^ 1)
            break
        pos = data.find(b'PK\x01\x02', pos + 46 + n + e + c)
    (root / name).write_bytes(data)
with FixtureZipFile(root / 'cumulative.zip', 'w', compression=zipfile.ZIP_DEFLATED) as z:
    for i in range(3): z.writestr(str(i), bytes([i]) * (40 * 1024))
with FixtureZipFile(root / 'duplicates.zip', 'w') as z:
    z.writestr('same', b'first'); z.writestr('same', b'second')
with FixtureZipFile(root / 'zip64.zip', 'w') as z:
    with z.open('data', 'w', force_zip64=True) as f: f.write(b'ZIP64 member')
with FixtureZipFile(root / 'metadata.zip', 'w', compression=zipfile.ZIP_STORED) as z:
    z.comment = b'archive comment'
    info = zipfile.ZipInfo('unicode/α.jdx', (2020, 1, 2, 3, 4, 6))
    info.create_system = 3
    info.external_attr = 0o100755 << 16
    info.comment = b'entry comment'
    info.extra = struct.pack('<HH', 0xCAFE, 3) + b'abc'
    z.writestr(info, b'##TITLE=Example\n' * 10_000)
    z.writestr('empty/', b'')
with FixtureZipFile(root / 'directory-data.zip', 'w') as z: z.writestr('directory/', b'not empty')
(root / 'truncated.zip').write_bytes((root / 'metadata.zip').read_bytes()[:-12])
with FixtureZipFile(root / 'tiny.zip', 'w') as z: z.writestr('data', b'x')
with FixtureZipFile(root / 'bad-directory-crc.zip', 'w') as z: z.writestr('empty/', b'')
data = bytearray((root / 'bad-directory-crc.zip').read_bytes())
struct.pack_into('<I', data, 14, 1)
struct.pack_into('<I', data, data.index(b'PK\x01\x02') + 16, 1)
(root / 'bad-directory-crc.zip').write_bytes(data)
data = bytearray((root / 'metadata.zip').read_bytes())
name_length = struct.unpack_from('<H', data, 26)[0]
data[30 + name_length + 4:30 + name_length + 7] = b'xyz'
(root / 'local-extra.zip').write_bytes(data)
data = bytearray((root / 'tiny.zip').read_bytes())
struct.pack_into('<H', data, 6, struct.unpack_from('<H', data, 6)[0] | 1)
pos = data.index(b'PK\x01\x02')
struct.pack_into('<H', data, pos + 8, struct.unpack_from('<H', data, pos + 8)[0] | 1)
(root / 'encrypted-flag.zip').write_bytes(data)
data = bytearray((root / 'tiny.zip').read_bytes())
pos = data.index(b'PK\x05\x06')
signature = b'PK\x05\x05' + struct.pack('<H', 4) + b'test'
old_length = struct.unpack_from('<I', data, pos + 12)[0]
data[pos:pos] = signature
struct.pack_into('<I', data, pos + len(signature) + 12, old_length + len(signature))
(root / 'signed-directory.zip').write_bytes(data)

# Equal local and central fields can still be partially interpreted by ZIP libraries.
ntfs_time = 132223104001234567
extras = {
    'ntfs-precision.zip': (0x000a, struct.pack('<IHHQQQ', 0, 1, 24, ntfs_time, ntfs_time, ntfs_time)),
    'unix-tail.zip': (0x000d, struct.pack('<IIHH', 1577923200, 1577923200, 1000, 1000) + b'link-target'),
}
for name, (tag, payload) in extras.items():
    with FixtureZipFile(root / name, 'w') as z:
        info = zipfile.ZipInfo('data', (2020, 1, 2, 3, 4, 6))
        info.extra = struct.pack('<HH', tag, len(payload)) + payload
        z.writestr(info, b'data' * 10000)
# Retain the rich fixture; provide an independently generated optimizable ZIP too.
with zipfile.ZipFile(root / 'metadata.zip') as source:
    with FixtureZipFile(root / 'metadata-no-extra.zip', 'w') as target:
        target.comment = source.comment
        for info in source.infolist():
            contents = source.read(info)
            info.extra = b''
            target.writestr(info, contents)

# Remove the central extra field while leaving the local header untouched.
data = bytearray((root / 'metadata.zip').read_bytes())
central = data.index(b'PK\x01\x02')
name_length, extra_length = struct.unpack_from('<HH', data, central + 28)
extra_start = central + 46 + name_length
del data[extra_start:extra_start + extra_length]
struct.pack_into('<H', data, central + 30, 0)
end = data.index(b'PK\x05\x06')
length = struct.unpack_from('<I', data, end + 12)[0]
struct.pack_into('<I', data, end + 12, length - extra_length)
(root / 'local-only-extra.zip').write_bytes(data)
