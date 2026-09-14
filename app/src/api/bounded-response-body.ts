/** Shared bounded, strict UTF-8 response consumption for API and byte-transfer endpoints. */
export class ResponseTooLargeError extends Error {}
export class InvalidUtf8Error extends Error {}
export class ResponseBodyIoError extends Error {}

export async function readBoundedBody(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (
    contentLength !== null &&
    /^\d+$/.test(contentLength) &&
    Number(contentLength) > maxBytes
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new ResponseTooLargeError();
  }
  if (response.body === null) {
    return "";
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let byteLength = 0;
  // Retain decoded chunks until the route-owned byte bound is reached. Joining
  // once avoids repeatedly copying the complete body as the stream arrives.
  const bodyChunks: string[] = [];
  try {
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      const pendingRead = reader.read();
      try {
        chunk = await pendingRead;
      } catch {
        throw new ResponseBodyIoError();
      }
      const { done, value } = chunk;
      if (done) {
        try {
          bodyChunks.push(decoder.decode());
          return bodyChunks.join("");
        } catch {
          throw new InvalidUtf8Error();
        }
      }
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ResponseTooLargeError();
      }
      try {
        bodyChunks.push(decoder.decode(value, { stream: true }));
      } catch {
        await reader.cancel().catch(() => undefined);
        throw new InvalidUtf8Error();
      }
    }
  } finally {
    reader.releaseLock();
  }
}
