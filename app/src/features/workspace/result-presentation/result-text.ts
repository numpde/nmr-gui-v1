/** Admit provider bytes to text-based presentation only as strict UTF-8. */
export function decodeUtf8ResultText(bytes: Uint8Array): string | undefined {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  try {
    // Keep an initial BOM as result evidence instead of silently removing it.
    return decoder.decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) return undefined;
    throw error;
  }
}
