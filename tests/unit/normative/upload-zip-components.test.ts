import { readFile } from "node:fs/promises";
import { BlobReader, configure, resetConfiguration, ZipReader } from "@zip.js/zip.js";
import { unzipSync } from "fflate";
import { afterAll, expect, it } from "vitest";
import { recompressUploadZip } from "../../../src/features/workspace/upload-zip-reader";
import { writeUploadZip } from "../../../src/features/workspace/upload-zip-writer";
import { archiveUpload } from "../../../src/features/workspace/upload-archive";

configure({ maxWorkers: 1 });
afterAll(resetConfiguration);

async function fixture(name: string): Promise<File> {
  return new File([await readFile(new URL(`../fixtures/upload-zip/${name}`, import.meta.url))], name);
}
const signal = () => new AbortController().signal;

it("recompresses concurrent ZIPs when the shared codec pool has one slot", async () => {
  const originals = await Promise.all([fixture("metadata-no-extra.zip"), fixture("metadata-no-extra.zip")]);
  const packed = await Promise.all(originals.map(file => recompressUploadZip(file, signal())));
  for (const [index, file] of packed.entries()) {
    expect(file.size).toBeLessThan(originals[index].size);
    expect(unzipSync(new Uint8Array(await file.arrayBuffer()))["unicode/α.jdx"])
      .toEqual(new TextEncoder().encode("##TITLE=Example\n".repeat(10_000)));
  }
});

it("writes streamed file contents with DEFLATE and preserves empty directories", async () => {
  const source = new Blob(["##TITLE=Example\n".repeat(20_000)]);
  const zip = await writeUploadZip(async (add) => {
    await add("spectrum.jdx", source.stream());
    await add("empty/", undefined);
  }, signal());
  expect(zip.size).toBeLessThan(source.size / 10);
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  expect(Object.keys(entries)).toEqual(["spectrum.jdx", "empty/"]);
  expect(entries["spectrum.jdx"]).toEqual(new Uint8Array(await source.arrayBuffer()));
});

it.each(["bad-crc.zip", "bad-deflated-crc.zip", "bad-last-crc.zip", "bad-directory-crc.zip"])(
  "rejects %s without returning a replacement", async (name) => {
    await expect(recompressUploadZip(await fixture(name), signal())).rejects.toThrow(/checksum check/);
  }
);

it.each(["truncated.zip", "duplicates.zip", "directory-data.zip"])(
  "rejects malformed input %s", async (name) => {
    await expect(recompressUploadZip(await fixture(name), signal())).rejects.toThrow();
  }
);

it("preserves file bytes, names, attributes, timestamps and comments when recompressing", async () => {
  const source = await fixture("metadata-no-extra.zip");
  const packed = await recompressUploadZip(source, signal());
  expect(packed.size).toBeLessThan(source.size);
  expect(packed.name).toBe(source.name);
  const bytes = unzipSync(new Uint8Array(await packed.arrayBuffer()));
  expect(Object.keys(bytes).sort()).toEqual(["empty/", "unicode/α.jdx"]);
  expect(new TextDecoder().decode(bytes["unicode/α.jdx"])).toBe("##TITLE=Example\n".repeat(10_000));
  const reader = new ZipReader(new BlobReader(packed), { checkCrc32: true, useWebWorkers: false });
  try {
    const entries = await reader.getEntries();
    const entry = entries.find(item => item.filename === "unicode/α.jdx")!;
    expect(entry.externalFileAttributes >>> 16).toBe(0o100755);
    expect(entry.comment).toBe("entry comment");
    expect(entry.lastModDate.getFullYear()).toBe(2020);
    expect(new TextDecoder().decode(reader.comment)).toBe("archive comment");
  } finally { await reader.close(); }
});

it("retains the original File when rebuilding would not make it smaller", async () => {
  const original = await fixture("tiny.zip");
  expect(await recompressUploadZip(original, signal())).toBe(original);
});

it("counts expanded bytes across entries rather than resetting the budget per entry", async () => {
  await expect(recompressUploadZip(await fixture("cumulative.zip"), signal(), 64 * 1024))
    .rejects.toThrow(/preparation budget/);
});

it("cancels the ZIP writer after source streaming has begun", async () => {
  const controller = new AbortController();
  let pulls = 0;
  let cancelled = false;
  const input = new ReadableStream<Uint8Array>({ pull(output) {
    pulls++;
    output.enqueue(new Uint8Array(128 * 1024));
    controller.abort();
  }, cancel() { cancelled = true; } });
  await expect(writeUploadZip(async add => { await add("data", input); }, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(pulls).toBeGreaterThan(0);
  expect(cancelled).toBe(true);
});

it("does not begin a cancelled ZIP preparation", async () => {
  const controller = new AbortController(); controller.abort();
  await expect(archiveUpload(await fixture("metadata.zip"), controller.signal)).rejects.toMatchObject({ name: "AbortError" });
});

it.each(["encrypted-flag.zip", "signed-directory.zip"])("rejects %s without rewriting protection metadata", async name => {
  await expect(recompressUploadZip(await fixture(name), signal())).rejects.toThrow(/encrypted|signed/);
});

it("can read ZIP64 input while retaining the original when it should not be replaced", async () => {
  const source = await fixture("zip64.zip");
  expect(await recompressUploadZip(source, signal())).toBe(source);
});

it("cancels recompression while an entry's payload is being read", async () => {
  const original = await fixture("metadata.zip");
  const bytes = await original.arrayBuffer();
  const header = new DataView(bytes);
  const payloadOffset = 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const controller = new AbortController();
  let readPayload = false;
  class InterruptedFile extends File {
    override slice(start?: number, end?: number, contentType?: string): Blob {
      if (start === payloadOffset) { readPayload = true; controller.abort(); }
      return super.slice(start, end, contentType);
    }
  }
  const source = new InterruptedFile([bytes], "interrupted.zip");
  await expect(recompressUploadZip(source, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(readPayload).toBe(true);
});

it("preserves the initiating failure if source cancellation also rejects", async () => {
  const controller = new AbortController();
  const reason = new DOMException("Stopped", "AbortError");
  controller.abort(reason);
  let cancelled = false;
  const input = new ReadableStream<Uint8Array>({ cancel() {
    cancelled = true;
    throw new Error("Source cleanup failed");
  } });
  await expect(writeUploadZip(async add => { await add("data", input); }, controller.signal)).rejects.toBe(reason);
  expect(cancelled).toBe(true);
});

it("stops reading ZIP metadata when preparation is cancelled", async () => {
  const original = await fixture("metadata.zip");
  const controller = new AbortController();
  let reads = 0;
  class InterruptedFile extends File {
    override slice(start?: number, end?: number, contentType?: string): Blob {
      reads++;
      controller.abort();
      return super.slice(start, end, contentType);
    }
  }
  await expect(recompressUploadZip(new InterruptedFile([original], original.name), controller.signal))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(reads).toBe(1);
});

it("identifies a file read failure without claiming the ZIP needs rebuilding", async () => {
  const original = await fixture("metadata.zip");
  const cause = new DOMException("The file could not be read", "NotReadableError");
  class UnreadableFile extends File {
    override slice(): Blob { throw cause; }
  }
  const failure = await recompressUploadZip(new UnreadableFile([original], original.name), signal())
    .catch(error => error);
  expect(failure.message).toMatch(/Could not read.*ZIP file/);
  expect(failure.message).not.toMatch(/recreate|corrupt/i);
  expect(failure.cause).toBe(cause);
});

it.each(["metadata.zip", "local-extra.zip", "local-only-extra.zip", "ntfs-precision.zip", "unix-tail.zip"])(
  "preserves the exact original bytes of %s with extra metadata", async name => {
    const original = await fixture(name);
    expect(await recompressUploadZip(original, signal())).toBe(original);
  }
);

it("still checks CRCs when extra metadata requires retaining the original", async () => {
  const original = await fixture("ntfs-precision.zip");
  const bytes = new Uint8Array(await original.arrayBuffer());
  const header = new DataView(bytes.buffer);
  const payload = 30 + header.getUint16(26, true) + header.getUint16(28, true);
  bytes[payload] = bytes[payload]! ^ 1;
  await expect(recompressUploadZip(new File([bytes], original.name), signal()))
    .rejects.toThrow(/checksum check/);
});

it("identifies a file read failure after entry streaming has begun", async () => {
  const original = await fixture("metadata.zip");
  const header = new DataView(await original.arrayBuffer());
  const payloadOffset = 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const cause = new DOMException("The file could not be read", "NotReadableError");
  let reachedPayload = false;
  class UnreadableBlob extends Blob {
    override async arrayBuffer(): Promise<ArrayBuffer> { throw cause; }
  }
  class UnreadableFile extends File {
    override slice(start?: number, end?: number, contentType?: string): Blob {
      if (start === payloadOffset) { reachedPayload = true; return new UnreadableBlob(); }
      return super.slice(start, end, contentType);
    }
  }
  const failure = await recompressUploadZip(new UnreadableFile([original], original.name), signal())
    .catch(error => error);
  expect(reachedPayload).toBe(true);
  expect(failure.message).toMatch(/Could not read.*ZIP file/);
  expect(failure.cause).toBe(cause);
});
