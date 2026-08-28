// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  OpaqueIdentifier,
  compactOpaqueIdentifier
} from "../../../src/ui/OpaqueIdentifier";

const PAYLOAD = "0123456789abcdef".repeat(4);
const VALUE = `analysis_result:sha256:${PAYLOAD}`;

afterEach(cleanup);

describe("OpaqueIdentifier", () => {
  it("bounds compact values while preserving useful identity context", () => {
    const compactValue = compactOpaqueIdentifier(VALUE);
    expect(compactValue.length).toBeLessThanOrEqual(34);
    expect(compactValue.startsWith("analysis_result:sha256:")).toBe(true);
    expect(compactValue.endsWith("bcdef")).toBe(true);
    expect(compactValue.match(/…/g)).toHaveLength(1);
    const longPrefixValue = `${"long-prefix".repeat(4)}:${
      "payload".repeat(10)
    }`;
    const compactLongPrefix = compactOpaqueIdentifier(longPrefixValue);
    expect(compactLongPrefix.length).toBeLessThanOrEqual(34);
    expect(compactLongPrefix.startsWith(longPrefixValue.slice(0, 6))).toBe(true);
    expect(compactLongPrefix.endsWith(longPrefixValue.slice(-6))).toBe(true);
    expect(compactLongPrefix.match(/…/g)).toHaveLength(1);
    expect(compactOpaqueIdentifier("job:short")).toBe("job:short");

    const unicodeValue = `schema:${"a".repeat(20)}${"🧪".repeat(20)}`;
    const compactUnicode = compactOpaqueIdentifier(unicodeValue);
    expect(Array.from(compactUnicode)).toHaveLength(34);
    expect(Array.from(compactUnicode).every((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return codePoint < 0xd800 || codePoint > 0xdfff;
    })).toBe(true);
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
