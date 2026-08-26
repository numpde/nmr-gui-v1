import { describe, expect, it } from "vitest";

import {
  IDENTITY_COLOR_KEY_PERIOD,
  identityColorHue
} from "../../../src/ui/identity-color";

const identities = [
  "mol_from_1h_13c_formula",
  "mol_from_1h_peaks",
  "provider:dev",
  "provider:one"
];

describe("identity colors", () => {
  it("moves smoothly without rotating identities in lockstep", () => {
    const keys = Array.from(
      { length: IDENTITY_COLOR_KEY_PERIOD + 1 },
      (_, key) => key
    );
    const hues = identities.map((identity) =>
      keys.map((key) => identityColorHue(identity, key))
    );

    for (const trajectory of hues) {
      expect(circularDistance(
        valueAt(trajectory, trajectory.length - 1),
        valueAt(trajectory, 0)
      ))
        .toBeLessThan(1e-9);
      expect(largestAdjacentChange(trajectory)).toBeLessThanOrEqual(2);
      expect(largestVelocityChange(trajectory)).toBeLessThanOrEqual(0.1);
      expect(largestDistance(trajectory)).toBeGreaterThanOrEqual(45);
    }

    for (let left = 0; left < hues.length; left += 1) {
      for (let right = left + 1; right < hues.length; right += 1) {
        const leftHues = valueAt(hues, left);
        const rightHues = valueAt(hues, right);
        const relativeOffsets = keys.map((key) =>
          normalizeHue(valueAt(leftHues, key) - valueAt(rightHues, key))
        );
        expect(largestDistance(relativeOffsets)).toBeGreaterThanOrEqual(24);
      }
    }
  });
});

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
