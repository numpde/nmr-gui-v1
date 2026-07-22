import { describe, expect, it } from "vitest";

import { normalizedRmse } from "../helpers/image-difference";

const SMALL_GAUSSIAN_NOISE = [
  -4, -3, -2, -2, -1, -1, 0, 0,
  0, 0, 1, 1, 2, 2, 3, 4
];

const channelsWithNoise = (noise: readonly number[]) =>
  Uint8Array.from(noise, (difference) => 128 + difference);

describe("image difference metrics", () => {
  it("scores identical channels as zero", () => {
    const image = Uint8Array.from([0, 64, 128, 255]);

    expect(normalizedRmse(image, image)).toBe(0);
  });

  it("scores opposite channel values as one", () => {
    expect(normalizedRmse(
      Uint8Array.from([0, 255, 0, 255]),
      Uint8Array.from([255, 0, 255, 0])
    )).toBe(1);
  });

  it("scores small Gaussian noise near its normalized channel deviation", () => {
    const expected = new Uint8Array(SMALL_GAUSSIAN_NOISE.length).fill(128);

    expect(normalizedRmse(expected, channelsWithNoise(SMALL_GAUSSIAN_NOISE)))
      .toBeCloseTo(Math.sqrt(70 / 16) / 255);
  });

  it("does not amplify the same Gaussian noise in a larger image", () => {
    const repeatedNoise = [...SMALL_GAUSSIAN_NOISE, ...SMALL_GAUSSIAN_NOISE];
    const expected = new Uint8Array(repeatedNoise.length).fill(128);

    expect(normalizedRmse(expected, channelsWithNoise(repeatedNoise)))
      .toBeCloseTo(normalizedRmse(
        expected.subarray(0, SMALL_GAUSSIAN_NOISE.length),
        channelsWithNoise(SMALL_GAUSSIAN_NOISE)
      ));
  });
});
