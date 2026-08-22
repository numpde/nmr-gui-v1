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
  });

  it("offers copy only when its displayed value is compacted", () => {
    const view = render(
      <OpaqueIdentifier
        value="job:short"
        label="Job reference"
        copy="when-compacted"
      />
    );

    expect(screen.getByLabelText("job:short").parentElement?.dataset)
      .not.toHaveProperty("valueCompacted");
    expect(screen.queryByRole("button", { name: "Copy Job reference" }))
      .toBeNull();

    view.rerender(
      <OpaqueIdentifier
        value={VALUE}
        label="result reference"
        copy="when-compacted"
      />
    );
    expect(screen.getByLabelText(VALUE).parentElement?.dataset.valueCompacted)
      .toBe("true");
    expect(screen.getByRole("button", { name: "Copy result reference" }))
      .toBeTruthy();
  });
});
