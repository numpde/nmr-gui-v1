// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import userEvent from "@testing-library/user-event";
import { ColumnFilter } from "../../../src/features/workspace/ColumnFilter";
import { columnFilterMatches, useColumnFilter } from "../../../src/features/workspace/use-column-filter";

afterEach(cleanup);

describe("column filtering", () => {
  it("uses one fixed hint and control vocabulary without column-specific props", () => {
    render(<ColumnFilter value="" onChange={() => {}} suggestions={["alpha"]} />);
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Filter" });
    expect(input.placeholder).toBe("Filter");
    expect(screen.getByRole("button", { name: "Show suggestions" })).toBeDefined();
  });
  it.each(["pointer", "keyboard", "already typed"])("hides chosen suggestions until editing after %s selection", async method => {
    const user = userEvent.setup();
    function Example() {
      const filter = useColumnFilter("project");
      return <ColumnFilter value={filter.value} onChange={filter.onChange} suggestions={["alpha", "alpine", "beta"]} />;
    }
    render(<Example />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await user.type(input, method === "already typed" ? "alpha" : "alp");
    const option = await screen.findByRole("option", { name: "alpha" });
    expect(document.querySelector('button[aria-label="Show suggestions"]')).not.toBeNull();
    if (method === "keyboard") await user.keyboard("{ArrowDown}{Enter}");
    else fireEvent.click(option);
    expect(input.value).toBe("alpha");
    expect(document.querySelector('button[aria-label="Show suggestions"]')).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(input);
    await user.keyboard("{ArrowDown}");
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.keyboard("{End}{Backspace}");
    expect(input.value).toBe("alph");
    expect(document.querySelector('button[aria-label="Show suggestions"]')).not.toBeNull();
    expect(await screen.findByRole("option", { name: "alpha" })).toBeDefined();
    await user.type(input, "a");
    expect(document.querySelector('button[aria-label="Show suggestions"]')).not.toBeNull();
  });

  it("hides the trigger with no matches and restores it when matching text returns", async () => {
    const user = userEvent.setup();
    function Example() {
      const filter = useColumnFilter("project");
      return <ColumnFilter value={filter.value} onChange={filter.onChange} suggestions={["alpha", "beta"]} />;
    }
    render(<Example />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await user.type(input, "missing");
    expect(document.querySelector('button[aria-label="Show suggestions"]')).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(input.value).toBe("");
    expect(document.querySelector('button[aria-label="Show suggestions"]')).not.toBeNull();
  });
  it("clears without taking focus from another control, and retains focus when already active", async () => {
    const user = userEvent.setup();
    function Example() {
      const filter = useColumnFilter("project");
      return <><button>Other control</button><ColumnFilter value={filter.value} onChange={filter.onChange} /></>;
    }
    render(<Example />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await user.type(input, "sample");
    await user.click(screen.getByRole("button", { name: "Other control" }));
    const outside = document.activeElement;
    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(outside);
    await user.type(input, "sample");
    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
  });
  it("supports keyboard selection and Escape without replacing the query", async () => {
    const user = userEvent.setup();
    function Example() {
      const filter = useColumnFilter("project");
      return <ColumnFilter value={filter.value} onChange={filter.onChange} suggestions={["nmr", "other"]} />;
    }
    render(<Example />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await user.click(input);
    await user.type(input, "nm");
    await screen.findByRole("option", { name: "nmr" });
    await user.keyboard("{Escape}");
    expect(input.value).toBe("nm");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(input);
    await user.keyboard("{Escape}");
    expect(document.activeElement).not.toBe(input);
    expect(input.value).toBe("nm");
    await user.click(screen.getByRole("button", { name: "Show suggestions" }));
    await screen.findByRole("option", { name: "nmr" });
    await user.keyboard("{ArrowDown}{Enter}");
    expect(input.value).toBe("nmr");
    expect(document.activeElement).toBe(input);
  });
  it("Escape exits a filter without suggestions and preserves the query", async () => {
    const user = userEvent.setup();
    function Example() {
      const filter = useColumnFilter("project");
      return <ColumnFilter value={filter.value} onChange={filter.onChange} />;
    }
    render(<Example />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await user.type(input, "spectrum");
    await user.keyboard("{Escape}");
    expect(document.activeElement).not.toBe(input);
    expect(input.value).toBe("spectrum");
  });
  it("matches any supplied content, case-insensitively, and clears with whitespace", () => {
    expect(columnFilterMatches("  TEST  ", ["Test Job", "nmr", "job:one", "Open"])).toBe(true);
    expect(columnFilterMatches("JOB:ONE", ["job:one"])).toBe(true);
    expect(columnFilterMatches("nm", ["nmr"])).toBe(true);
    expect(columnFilterMatches("missing", ["Test Job"])).toBe(false);
    expect(columnFilterMatches("  ", [])).toBe(true);
    expect(columnFilterMatches("spectrum", ["Proton spectrum", "upload:one"])).toBe(true);
  });

  it("keeps column queries independent and clears them when their scope changes", () => {
    const { result, rerender } = renderHook(({ scope }) => ({
      jobs: useColumnFilter(scope), uploads: useColumnFilter(scope)
    }), { initialProps: { scope: "project-one" } });
    act(() => result.current.jobs.onChange("nmr"));
    expect(result.current.jobs.matches(["nmr-extension"])).toBe(true);
    expect(result.current.uploads.value).toBe("");
    rerender({ scope: "project-two" });
    expect(result.current.jobs.value).toBe("");
    rerender({ scope: "project-one" });
    expect(result.current.jobs.value).toBe("");
  });

  it("uses identical matching for typed and selected text without adding commentary", async () => {
    function Example() {
      const filter = useColumnFilter("project");
      return <><ColumnFilter value={filter.value} onChange={filter.onChange} suggestions={["nmr", "other"]} />
        <output>{String(filter.matches(["nmr-extension"]))}</output></>;
    }
    const { container } = render(<Example />);
    const input = screen.getByRole<HTMLInputElement>("combobox", { name: "Filter" });
    fireEvent.change(input, { target: { value: "nmr" } });
    expect(screen.getByRole("status").textContent).toBe("true");
    const before = container.textContent;
    fireEvent.click(screen.getByRole("button", { name: "Show suggestions" }));
    fireEvent.click(await screen.findByRole("option", { name: "nmr" }));
    await waitFor(() => expect(input.value).toBe("nmr"));
    expect(container.textContent).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(input.value).toBe("");
  });
});

describe("filter suggestion availability", () => {
  function Example({ suggestions }: { suggestions?: readonly string[] }) {
    const [value, onChange] = useState("");
    return <ColumnFilter value={value} onChange={onChange}
      {...(suggestions === undefined ? {} : { suggestions })} />;
  }

  it.each([
    { name: "no suggestions", suggestions: undefined },
    { name: "empty source", suggestions: [] },
    { name: "no matching suggestions", suggestions: ["alpha", "beta"] }
  ])("keeps the popup closed with $name", async ({ suggestions }) => {
    const user = userEvent.setup();
    render(<Example {...(suggestions === undefined ? {} : { suggestions })} />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await user.click(input);
    await user.type(input, "missing");
    await user.keyboard("{ArrowDown}");
    expect(input.value).toBe("missing");
    expect(input.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show suggestions" })).toBeNull();
  });

  it("opens matching choices and closes when their source becomes empty", async () => {
    const user = userEvent.setup();
    const view = render(<Example suggestions={["alpha", "beta"]} />);
    const input = screen.getByRole<HTMLInputElement>("combobox");
    await user.click(input);
    await user.type(input, "alp");
    expect(await screen.findByRole("option", { name: "alpha" })).toBeDefined();
    expect(screen.queryByRole("option", { name: "beta" })).toBeNull();
    view.rerender(<Example suggestions={[]} />);
    await waitFor(() => expect(input.getAttribute("aria-expanded")).toBe("false"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
