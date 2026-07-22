/** Compare equal-sized image channel buffers; lower scores mean less change. */
export type ImageDifferenceMetric = (
  expected: Uint8Array,
  actual: Uint8Array
) => number;

/** Return root-mean-square channel error normalized to the 8-bit range. */
export const normalizedRmse: ImageDifferenceMetric = (expected, actual) => {
  let squaredError = 0;
  for (let index = 0; index < expected.length; index += 1) {
    const difference = expected[index]! - actual[index]!;
    squaredError += difference * difference;
  }
  return Math.sqrt(squaredError / expected.length) / 255;
};

/** Return mean absolute channel error normalized to the 8-bit range. */
export const normalizedMeanAbsoluteError: ImageDifferenceMetric = (
  expected,
  actual
) => {
  let absoluteError = 0;
  for (let index = 0; index < expected.length; index += 1) {
    absoluteError += Math.abs(expected[index]! - actual[index]!);
  }
  return absoluteError / expected.length / 255;
};
