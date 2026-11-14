// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ReadOnlyJobInput } from "../../../src/features/job-details/ReadOnlyJobInput";

afterEach(cleanup);

describe("read-only job input", () => {
  it("automatically indents JSON without a format selector", () => {
    const { container } = render(<ReadOnlyJobInput specification={'{"formula":"C2H6","peaks":[1,2]}'} />);
    expect(container.querySelector("pre")!.textContent).toBe(
      '{\n  "formula": "C2H6",\n  "peaks": [\n    1,\n    2\n  ]\n}'
    );
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("pre")!.tabIndex).toBe(0);
  });

  it.each([
    "Formula C2H6\n1H: 1.2 ppm",
    "  plain text\r\n\twith whitespace  ",
    '{"unfinished":',
    '{"trailing":1,}',
    ""
  ])("preserves non-JSON input exactly: %j", specification => {
    const { container } = render(<ReadOnlyJobInput specification={specification} />);
    expect(container.querySelector("pre")!.textContent).toBe(specification);
  });

  it.each(["null", "true", "123", '"a string"', "{}", "[]"])(
    "accepts the JSON root value %s", specification => {
      const { container } = render(<ReadOnlyJobInput specification={specification} />);
      expect(container.querySelector("pre")!.textContent).toBe(specification);
      expect(container.querySelector("pre")!.tabIndex).toBe(0);
    }
  );

  it("preserves numeric literals, escapes, string whitespace and duplicate keys", () => {
    const source = String.raw`{"n":9007199254740993,"n":-0,"exp":1e1000,"s":"a  b\\c\"d\u0061"}`;
    const { container } = render(<ReadOnlyJobInput specification={source} />);
    expect(container.querySelector("pre")!.textContent).toBe(String.raw`{
  "n": 9007199254740993,
  "n": -0,
  "exp": 1e1000,
  "s": "a  b\\c\"d\u0061"
}`);
  });

  it("switches presentation when the selected input changes", () => {
    const { container, rerender } = render(<ReadOnlyJobInput specification='{"a":1}' />);
    rerender(<ReadOnlyJobInput specification="1H: 1.2 ppm" />);
    expect(container.querySelector("pre")!.textContent).toBe("1H: 1.2 ppm");
    expect(container.querySelector("pre")!.tabIndex).toBe(-1);
    rerender(<ReadOnlyJobInput specification='[2]' />);
    expect(container.querySelector("pre")!.textContent).toBe("[\n  2\n]");
  });
});
