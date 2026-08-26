import { describe, expect, it } from "vitest";

import {
  IDENTITY_COLOR_KEY_PERIOD,
  analysisIdentityColor,
  providerIdentityColor,
  type IdentityColorStyle
} from "../../../src/ui/identity-color";
import {
  analysisKindRef,
  providerRef
} from "../helpers/public-api-refs";

const MAX_STEP_DEGREES = 2.5;
const MAX_VELOCITY_CHANGE_DEGREES = 0.1;
const MIN_TRAJECTORY_DIAMETER_DEGREES = 45;
const MIN_RELATIVE_TRAJECTORY_DIAMETER_DEGREES = 24;
const nearLockstepRegressionPair = [
  providerRef("provider:test-3128"),
  providerRef("provider:test-9426")
];

const representativeIdentityColors = [
  (key: number) => analysisIdentityColor(
    analysisKindRef("mol_from_1h_13c_formula"),
    key
  ),
  (key: number) => analysisIdentityColor(
    analysisKindRef("mol_from_1h_peaks"),
    key
  ),
  (key: number) => providerIdentityColor(providerRef("provider:dev"), key),
  (key: number) => providerIdentityColor(providerRef("provider:one"), key),
  ...nearLockstepRegressionPair.map((ref) =>
    (key: number) => providerIdentityColor(ref, key)
  )
];

describe("identity colors", () => {
  it("moves smoothly without rotating identities in lockstep", () => {
    const keys = Array.from(
      { length: IDENTITY_COLOR_KEY_PERIOD + 1 },
      (_, key) => key
    );
    const hues = representativeIdentityColors.map((colorAtKey) =>
      keys.map((key) => hueFrom(colorAtKey(key)))
    );

    for (const trajectory of hues) {
      expect(circularDistance(
        valueAt(trajectory, trajectory.length - 1),
        valueAt(trajectory, 0)
      ))
        .toBeLessThan(1e-9);
      expect(largestAdjacentChange(trajectory))
        .toBeLessThanOrEqual(MAX_STEP_DEGREES);
      expect(largestVelocityChange(trajectory))
        .toBeLessThanOrEqual(MAX_VELOCITY_CHANGE_DEGREES);
      expect(largestDistance(trajectory))
        .toBeGreaterThanOrEqual(MIN_TRAJECTORY_DIAMETER_DEGREES);
    }

    for (let left = 0; left < hues.length; left += 1) {
      for (let right = left + 1; right < hues.length; right += 1) {
        const leftHues = valueAt(hues, left);
        const rightHues = valueAt(hues, right);
        const relativeOffsets = keys.map((key) =>
          normalizeHue(valueAt(leftHues, key) - valueAt(rightHues, key))
        );
        expect(largestDistance(relativeOffsets))
          .toBeGreaterThanOrEqual(
            MIN_RELATIVE_TRAJECTORY_DIAMETER_DEGREES
          );
      }
    }
  });
});

function hueFrom(color: IdentityColorStyle): number {
  const hue = color.backgroundColor.match(/ ([\d.]+)deg\)$/)?.[1];
  if (hue === undefined) throw new Error("Identity color has no hue.");
  return Number(hue);
}

function largestAdjacentChange(hues: readonly number[]): number {
  return Math.max(...hues.slice(0, -1).map((value, index) =>
    circularDistance(value, valueAt(hues, index + 1))
  ));
}

function largestVelocityChange(hues: readonly number[]): number {
  const velocities = hues.slice(0, -1).map((value, index) =>
    signedCircularChange(value, valueAt(hues, index + 1))
  );
  return Math.max(...velocities.map((velocity, index) =>
    Math.abs(velocity - valueAt(velocities, (index + 1) % velocities.length))
  ));
}

function largestDistance(hues: readonly number[]): number {
  let largest = 0;
  for (const left of hues) {
    for (const right of hues) {
      largest = Math.max(largest, circularDistance(left, right));
    }
  }
  return largest;
}

function circularDistance(left: number, right: number): number {
  return Math.abs((left - right + 540) % 360 - 180);
}

function signedCircularChange(from: number, to: number): number {
  return (to - from + 540) % 360 - 180;
}

function normalizeHue(hue: number): number {
  return (hue % 360 + 360) % 360;
}

function valueAt<Value>(values: readonly Value[], index: number): Value {
  const value = values[index];
  if (value === undefined) throw new Error("Missing trajectory sample.");
  return value;
}
