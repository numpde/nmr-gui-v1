import { describe, expect, it } from "vitest";

import {
  columnCollectionState
} from "../../../src/features/workspace/ColumnStateIndicator";

describe("column collection state", () => {
  it.each([
    [{ current: false, loading: false, succeeded: true, shownCount: 0 }, "unknown"],
    [{ current: true, loading: true, succeeded: false, shownCount: 0 }, "loading"],
    [{ current: true, loading: false, succeeded: true, shownCount: 0 }, "empty"],
    [{ current: true, loading: false, succeeded: false, shownCount: 0 }, null],
    [{ current: false, loading: true, succeeded: false, shownCount: 1 }, null]
  ] as const)("%o -> %s", (input, expected) => {
    expect(columnCollectionState(input)).toBe(expected);
  });
});
