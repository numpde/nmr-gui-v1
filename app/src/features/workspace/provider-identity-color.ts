import type { ProviderRef } from "../../api/provider-ref";

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const UINT32_RANGE = 0x1_0000_0000;
const HUE_RANGE = 360;

export function providerIdentityHue(providerRef: ProviderRef): number {
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < providerRef.length; index += 1) {
    hash ^= providerRef.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return (hash >>> 0) / UINT32_RANGE * HUE_RANGE;
}
