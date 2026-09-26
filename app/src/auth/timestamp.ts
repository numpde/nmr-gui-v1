/** Owns the bounded creation and expiry window signed into each request. */
import { rootContract } from "../generated/nmr-api/root-contract";

const MAX_SIGNATURE_LIFETIME_SECONDS =
  rootContract.signatureProfile.maximum_signature_lifetime_seconds;
const DEFAULT_SIGNATURE_LIFETIME_SECONDS = Math.min(
  60,
  MAX_SIGNATURE_LIFETIME_SECONDS
);

export type SignatureTimestamps = Readonly<{
  created: number;
  expires: number;
}>;

/** Create a bounded signature window from browser-clock milliseconds. */
export function createSignatureTimestamps(): SignatureTimestamps {
  const nowMs = Date.now();
  const lifetimeSeconds = DEFAULT_SIGNATURE_LIFETIME_SECONDS;
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new Error("Signature timestamp clock value must be a non-negative finite number.");
  }
  const created = Math.floor(nowMs / 1000);
  if (
    !Number.isSafeInteger(created) ||
    !Number.isSafeInteger(created + lifetimeSeconds)
  ) {
    throw new Error("Signature timestamp seconds must be safe integers.");
  }

  return requireSignatureTimestamps({
    created,
    expires: created + lifetimeSeconds
  });
}

/** Admit exact safe-integer seconds with a bounded positive lifetime. */
export function requireSignatureTimestamps(
  timestamps: SignatureTimestamps
): SignatureTimestamps {
  const { created, expires } = timestamps;
  if (!Number.isSafeInteger(created) || !Number.isSafeInteger(expires)) {
    throw new Error("Signature timestamps must be safe integer seconds.");
  }
  if (
    created < 0 ||
    expires <= created ||
    expires - created > MAX_SIGNATURE_LIFETIME_SECONDS
  ) {
    throw new Error(
      `Signature timestamps must use a positive lifetime of at most ${MAX_SIGNATURE_LIFETIME_SECONDS} seconds.`
    );
  }
  return Object.freeze({ created, expires });
}
