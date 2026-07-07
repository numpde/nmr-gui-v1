export type CredentialMetadata = {
  keyId: string;
};

export function normalizeCredentialMetadata(keyId: string): CredentialMetadata {
  const normalizedKeyId = keyId.trim();
  if (
    normalizedKeyId === "" ||
    normalizedKeyId !== keyId ||
    !isPrintableAscii(normalizedKeyId)
  ) {
    throw new Error("Credential key id must be non-empty printable text without surrounding whitespace.");
  }

  return {
    keyId: normalizedKeyId
  };
}

function isPrintableAscii(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined || codePoint < 0x20 || codePoint > 0x7e) {
      return false;
    }
  }
  return true;
}
