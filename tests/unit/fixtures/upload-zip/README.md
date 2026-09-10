# Production ZIP component fixtures

These fixtures exercise the components used by Upload preparation, through
`tests/unit/normative/upload-zip-components.test.ts`. They contain synthetic data,
not user files. Python's standard-library ZIP writer generates them independently
of the production zip.js implementation.

Run the complete suite in the maintained, offline test container:

```sh
make tests
```

Regenerate the fixture bytes when deliberately changing the cases:

```sh
python3 tests/unit/fixtures/upload-zip/generate.py
```

The generator uses fixed dates. Its duplicate-name warning is expected.

Cases cover stored and deflated bad CRCs, a bad final entry after a valid entry,
bad directory CRCs, missing trailing bytes, duplicate paths, directories containing
file data, ZIP64 input, cumulative expansion, metadata preservation, and retaining
extra metadata, including NTFS timestamp precision and Unix trailing fields. The encrypted fixture declares encryption in both headers;
it tests rejection before decryption. The signed fixture contains a signature
record; it tests rejection before rewriting, not cryptographic signature validation.

The component tests also cover streamed writing, cancellation during entry reads,
upstream stream cancellation, and retaining the original when the candidate is not
smaller. Folder traversal and selection lifetime have separate existing unit tests.

Payload processing is streamed. The candidate ZIP and parsed directory metadata
still occupy memory; these tests do not prove constant memory usage. Recompression
has an explicit 4 GiB expanded-byte preparation budget, distinct from API limits.

ZIPs with extra fields retain their original bytes after CRC validation, because
rebuilding interpreted fields can lose data. ZIPs without extra fields remain
eligible for recompression. The metadata-no-extra fixture proves that path.
