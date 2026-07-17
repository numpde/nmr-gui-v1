// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  OpaqueIdentifier,
  compactOpaqueIdentifier
} from "../../../src/ui/OpaqueIdentifier";

const VALUE = `analysis_result:sha256:${"a".repeat(64)}`;

afterEach(cleanup);

describe("OpaqueIdentifier", () => {
  it("preserves the namespace while compacting only the opaque payload", () => {
    expect(compactOpaqueIdentifier(VALUE)).toBe(
      `analysis_result:sha256:${"a".repeat(10)}…${"a".repeat(8)}`
    );
    expect(compactOpaqueIdentifier("job:short")).toBe("job:short");
  });

  it("keeps the exact value accessible and copies it without reformatting", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    render(<OpaqueIdentifier value={VALUE} label="result reference" />);

    expect(screen.getByLabelText(VALUE).getAttribute("title")).toBe(VALUE);
    expect(screen.queryByText(VALUE)).toBeNull();
    await user.click(screen.getByRole("button", {
      name: "Copy result reference"
    }));

    expect(writeText).toHaveBeenCalledWith(VALUE);
    expect(screen.getByRole("button", {
      name: "Copy result reference"
    }).textContent).toBe("Copied");
  });
});
