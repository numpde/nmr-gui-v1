import { describe, expect, it } from "vitest";

import {
  type ImageDifferenceMetric,
  normalizedMeanAbsoluteError,
  normalizedRmse
} from "../helpers/image-difference";

// Rounded mid-quantiles of N(0, 2²) across sixteen equal-probability bins.
const ROUNDED_GAUSSIAN_QUANTILES = [
  -4, -3, -2, -2, -1, -1, 0, 0,
  0, 0, 1, 1, 2, 2, 3, 4
];

const channelsWithNoise = (noise: readonly number[]) =>
  Uint8Array.from(noise, (difference) => 128 + difference);

const METRICS: readonly Readonly<{
  expectedRoundedGaussianScore: number;
  measure: ImageDifferenceMetric;
  name: string;
}>[] = [
  {
    expectedRoundedGaussianScore: Math.sqrt(70 / 16) / 255,
    measure: normalizedRmse,
    name: "normalized RMSE"
  },
  {
    expectedRoundedGaussianScore: 26 / 16 / 255,
    measure: normalizedMeanAbsoluteError,
    name: "normalized mean absolute error"
  }
];

describe("image difference metrics", () => {
  for (const metric of METRICS) {
    describe(metric.name, () => {
      it("scores identical channels as zero", () => {
        const image = Uint8Array.from([0, 64, 128, 255]);

        expect(metric.measure(image, image)).toBe(0);
      });

      it("scores opposite channel values as one", () => {
        expect(metric.measure(
          Uint8Array.from([0, 255, 0, 255]),
          Uint8Array.from([255, 0, 255, 0])
        )).toBe(1);
      });

      it("scores rounded Gaussian quantiles at their normalized channel deviation", () => {
        const expected = new Uint8Array(
          ROUNDED_GAUSSIAN_QUANTILES.length
        ).fill(128);

        expect(metric.measure(
          expected,
          channelsWithNoise(ROUNDED_GAUSSIAN_QUANTILES)
        )).toBeCloseTo(metric.expectedRoundedGaussianScore);
      });

      it("does not amplify the same rounded-quantile sample in a larger image", () => {
        const repeatedNoise = [
          ...ROUNDED_GAUSSIAN_QUANTILES,
          ...ROUNDED_GAUSSIAN_QUANTILES
        ];
        const expected = new Uint8Array(repeatedNoise.length).fill(128);

        expect(metric.measure(expected, channelsWithNoise(repeatedNoise)))
          .toBeCloseTo(metric.measure(
            expected.subarray(0, ROUNDED_GAUSSIAN_QUANTILES.length),
            channelsWithNoise(ROUNDED_GAUSSIAN_QUANTILES)
          ));
      });
    });
  }
});
