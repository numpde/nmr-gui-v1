import { describe, expect, it } from "vitest";

import {
  stateLabel,
  stateDisplay
} from "../../../src/ui/state-display";

describe("workspace state display", () => {
  it("presents a state without a mark", () => {
    expect(stateDisplay("expired")).toEqual({ label: "Expired" });
    expect(stateLabel("expired")).toBe("Expired");
  });
});
