import { bytesToHex } from "./encoding";

const RAW_ED25519_SEED_BYTES = 32;
const RAW_ED25519_SEED_HEX_LENGTH = RAW_ED25519_SEED_BYTES * 2;
const HEX_RE = /^[0-9a-fA-F]+$/;

export type RawPrivateSeed = {
  bytes: Uint8Array;
  normalizedHex: string;
};

export function parseRawPrivateSeedHex(input: string): RawPrivateSeed {
  const normalizedHex = input.trim().toLowerCase();
  if (
    normalizedHex.length !== RAW_ED25519_SEED_HEX_LENGTH ||
    !HEX_RE.test(normalizedHex)
  ) {
    throw new Error("Raw private seed must be 32 bytes encoded as hex.");
  }

  const bytes = new Uint8Array(RAW_ED25519_SEED_BYTES);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(
      normalizedHex.slice(index * 2, index * 2 + 2),
      16
    );
  }

  return { bytes, normalizedHex: bytesToHex(bytes) };
}
