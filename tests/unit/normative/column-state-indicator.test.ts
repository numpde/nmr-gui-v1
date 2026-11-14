// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import {
  columnCollectionState, ColumnStateSymbol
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


afterEach(cleanup);

it.each(["loading", "empty", "unknown"] as const)("keeps %s state wording in the shared nonvisual label", kind => {
  const label = "Arbitrary accessible state description";
  const { container } = render(createElement(ColumnStateSymbol, { kind, label }));
  const text = container.querySelector(".column-workspace__state-label");
  expect(text?.textContent).toBe(label);
  expect(container.querySelector(`[data-status-mark="${kind === "loading" ? "progress" : kind}"]`)).not.toBeNull();
  expect(container.textContent).toBe(label);
});
