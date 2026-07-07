const DEFAULT_SIGNATURE_LIFETIME_SECONDS = 60;
const MAX_SIGNATURE_LIFETIME_SECONDS = 300;

export type SignatureTimestamps = {
  created: number;
  expires: number;
};

export function createSignatureTimestamps(
  nowMs = Date.now(),
  lifetimeSeconds = DEFAULT_SIGNATURE_LIFETIME_SECONDS
): SignatureTimestamps {
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new Error("Signature timestamp clock value must be a non-negative finite number.");
  }
  if (
    !Number.isInteger(lifetimeSeconds) ||
    lifetimeSeconds <= 0 ||
    lifetimeSeconds > MAX_SIGNATURE_LIFETIME_SECONDS
  ) {
    throw new Error("Signature lifetime must be an integer from 1 to 300 seconds.");
  }

  const created = Math.floor(nowMs / 1000);
  if (
    !Number.isSafeInteger(created) ||
    !Number.isSafeInteger(created + lifetimeSeconds)
  ) {
    throw new Error("Signature timestamp seconds must be safe integers.");
  }

  return {
    created,
    expires: created + lifetimeSeconds
  };
}
