// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ColumnWorkspace } from "../../../src/features/workspace/ColumnWorkspace";

afterEach(cleanup);

describe("ColumnWorkspace", () => {
  it("renders every workspace column in order", () => {
    render(<ColumnWorkspace />);

    expect(screen.getAllByRole("region").map((region) =>
      within(region).getByRole("heading").textContent
    ))
      .toEqual([
        "Users",
        "Projects",
        "Jobs / Analyses",
        "Providers",
        "Attempts",
        "Results"
      ]);
  });
});
