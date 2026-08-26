import type { CSSProperties } from "react";

import type { AnalysisKindRef } from "../api/analysis-kind-ref";
import type { ProviderRef } from "../api/provider-ref";

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const UINT32_RANGE = 0x1_0000_0000;
const IDENTITY_COLOR_HASH_DOMAIN = "identity-color-v1";
const IDENTITY_COLOR_MODULATION_DEGREES = 36;
const DEGREES_TO_RADIANS = Math.PI / 180;

export const IDENTITY_COLOR_KEY_DEFAULT = 0;
export const IDENTITY_COLOR_KEY_PERIOD = 360;

export type IdentityColorStyle = CSSProperties & Readonly<{
  "--identity-color-hue": string;
}>;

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

export function identityColorHue(identity: string, key: number): number {
  const normalizedKey = normalizeIdentityColorKey(key);
  const baseHue = unitHash(identity) * IDENTITY_COLOR_KEY_PERIOD;
  const phase = unitHash(identity, "phase") * IDENTITY_COLOR_KEY_PERIOD;
  const direction = identityHash(identity, "direction") % 2 === 0 ? -1 : 1;
  const phaseRadians = phase * DEGREES_TO_RADIANS;
  const keyedPhaseRadians = (normalizedKey + phase) * DEGREES_TO_RADIANS;
  return normalizeHue(
    baseHue + direction * normalizedKey +
    IDENTITY_COLOR_MODULATION_DEGREES * (
      Math.sin(keyedPhaseRadians) - Math.sin(phaseRadians)
    )
  );
}

export function normalizeIdentityColorKey(value: number): number {
  return (
    Math.round(value) % IDENTITY_COLOR_KEY_PERIOD + IDENTITY_COLOR_KEY_PERIOD
  ) % IDENTITY_COLOR_KEY_PERIOD;
}

function identityColor(identity: string, key: number): IdentityColorStyle {
  return { "--identity-color-hue": `${identityColorHue(identity, key)}deg` };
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
