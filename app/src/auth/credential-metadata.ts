export type CredentialMetadata = {
  keyId: string;
};

export function normalizeCredentialMetadata(keyId: string): CredentialMetadata {
  const normalizedKeyId = keyId.trim();
  if (normalizedKeyId === "") {
    throw new Error("Credential key id is required.");
  }

  return {
    keyId: normalizedKeyId
  };
}
