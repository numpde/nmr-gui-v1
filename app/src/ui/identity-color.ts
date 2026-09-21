import type { AnalysisKindRef } from "../api/analysis-kind-ref";
import type { PrincipalRef } from "../api/principal-ref";
import type { ProjectRef } from "../api/project-ref";
import type { UploadRef } from "../api/upload-metadata";
import type { ProviderRef } from "../api/provider-ref";

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const UINT32_RANGE = 0x1_0000_0000;
const IDENTITY_COLOR_HASH_DOMAIN = "identity-color-v1";
const PRIMARY_MODULATION_DEGREES = 36;
const SECONDARY_MODULATION_DEGREES = 24;
const DEGREES_TO_RADIANS = Math.PI / 180;

export const IDENTITY_COLOR_KEY_DEFAULT = 0;
export const IDENTITY_COLOR_KEY_PERIOD = 360;

export type IdentityColorStyle = Readonly<{ backgroundColor: string }>;

export function analysisIdentityColor(
  analysisKindRef: AnalysisKindRef,
  key: number
): IdentityColorStyle {
  return identityColor(analysisKindRef, key);
}

export function providerIdentityColor(
  providerRef: ProviderRef,
  key: number
): IdentityColorStyle {
  return identityColor(providerRef, key);
}

export function uploadIdentityColor(
  uploadRef: UploadRef,
  key: number
): IdentityColorStyle {
  return identityColor(uploadRef, key);
}

export function principalIdentityColor(
  principalRef: PrincipalRef,
  key: number
): IdentityColorStyle {
  return identityColor(principalRef, key);
}

export function projectIdentityColor(
  projectRef: ProjectRef,
  key: number
): IdentityColorStyle {
  return identityColor(projectRef, key);
}

function identityColorHue(identity: string, key: number): number {
  const normalizedKey = normalizeIdentityColorKey(key);
  const baseHue = unitHash(identity) * IDENTITY_COLOR_KEY_PERIOD;
  const rotationDirection = identityHash(identity, "direction") % 2 === 0
    ? -1
    : 1;
  const rotationOffset = rotationDirection * normalizedKey;
  const divergenceOffset = anchoredSineOffset(
    normalizedKey,
    unitHash(identity, "phase") * IDENTITY_COLOR_KEY_PERIOD,
    1,
    PRIMARY_MODULATION_DEGREES
  ) + anchoredSineOffset(
    normalizedKey,
    unitHash(identity, "secondary-phase") * IDENTITY_COLOR_KEY_PERIOD,
    2,
    SECONDARY_MODULATION_DEGREES
  );
  return normalizeHue(baseHue + rotationOffset + divergenceOffset);
}

export function normalizeIdentityColorKey(value: number): number {
  return (
    Math.round(value) % IDENTITY_COLOR_KEY_PERIOD + IDENTITY_COLOR_KEY_PERIOD
  ) % IDENTITY_COLOR_KEY_PERIOD;
}

function identityColor(identity: string, key: number): IdentityColorStyle {
  return {
    backgroundColor: `oklch(var(--color-identity-lightness) var(--color-identity-chroma) ${
      identityColorHue(identity, key)
    }deg)`
  };
}

function anchoredSineOffset(
  key: number,
  phaseDegrees: number,
  harmonicMultiplier: number,
  amplitudeDegrees: number
): number {
  const initialPhase = phaseDegrees * DEGREES_TO_RADIANS;
  const keyedPhase = (
    harmonicMultiplier * key + phaseDegrees
  ) * DEGREES_TO_RADIANS;
  return amplitudeDegrees * (Math.sin(keyedPhase) - Math.sin(initialPhase));
}

function unitHash(identity: string, dimension?: string): number {
  return identityHash(identity, dimension) / UINT32_RANGE;
}

function identityHash(identity: string, dimension?: string): number {
  let hash = FNV_OFFSET_BASIS;
  hash = hashText(hash, IDENTITY_COLOR_HASH_DOMAIN);
  hash = hashText(hash, dimension === undefined
    ? `\0${identity}`
    : `\0${dimension}\0${identity}`
  );
  return finalizeHash(hash);
}

function normalizeHue(hue: number): number {
  return (hue % IDENTITY_COLOR_KEY_PERIOD + IDENTITY_COLOR_KEY_PERIOD) %
    IDENTITY_COLOR_KEY_PERIOD;
}

function finalizeHash(hash: number): number {
  let mixed = hash ^ (hash >>> 16);
  mixed = Math.imul(mixed, 0x85ebca6b);
  mixed ^= mixed >>> 13;
  mixed = Math.imul(mixed, 0xc2b2ae35);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

function hashText(hash: number, value: string): number {
  let nextHash = hash;
  for (let index = 0; index < value.length; index += 1) {
    nextHash ^= value.charCodeAt(index);
    nextHash = Math.imul(nextHash, FNV_PRIME);
  }
  return nextHash;
}
