import { describe, expect, it } from "vitest";

import {
  stateLabel,
  stateSentence
} from "../../../src/features/workspace/state-display";

describe("workspace state display", () => {
  it("presents glyph-free states through both text contracts", () => {
    expect(stateSentence("expired")).toBe("Expired");
    expect(stateLabel("expired")).toBe("Expired");
  });
});
