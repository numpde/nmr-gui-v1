// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FeatureErrorBoundary } from "../../../src/ui/FeatureErrorBoundary";

function ThrowValue({ value }: { value: unknown }): never {
  throw value;
}

describe("FeatureErrorBoundary", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders a healthy subtree unchanged", () => {
    render(
      <StrictMode>
        <FeatureErrorBoundary label="Healthy feature">
          <p>healthy child</p>
        </FeatureErrorBoundary>
      </StrictMode>
    );

    expect(screen.getByText("healthy child")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("contains a descendant error without replacing its sibling", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <StrictMode>
        <p>outside sibling</p>
        <FeatureErrorBoundary label="Result preview">
          <ThrowValue value={new Error("Renderer failed")} />
        </FeatureErrorBoundary>
      </StrictMode>
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Result preview could not be displayed."
    );
    expect(screen.getByRole("alert").textContent).not.toContain("Renderer failed");
    expect(screen.getByText("outside sibling")).toBeTruthy();
  });

  it("does not expose a non-Error thrown value", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <FeatureErrorBoundary label="Malformed failure">
        <ThrowValue value="plain failure" />
      </FeatureErrorBoundary>
    );

    expect(screen.getByRole("alert").textContent).not.toContain("plain failure");
  });

  it("renders caller-owned consequence guidance", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <FeatureErrorBoundary
        failureMessage="Inspect current state before repeating the operation."
        label="Stateful feature"
      >
        <ThrowValue value={new Error("render failed")} />
      </FeatureErrorBoundary>
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Inspect current state before repeating the operation."
    );
  });

  it("retries rendering only after an explicit action", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let fail = true;
    function ControlledFailure() {
      if (fail) throw new Error("Transient render failure");
      return <p>recovered child</p>;
    }

    render(
      <FeatureErrorBoundary
        label="Retryable feature"
        retryLabel="Retry feature"
      >
        <ControlledFailure />
      </FeatureErrorBoundary>
    );

    expect(screen.queryByText("recovered child")).toBeNull();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry feature" }));
    expect(screen.getByText("recovered child")).toBeTruthy();
  });

  it("returns focus to the named region after a successful retry", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let fail = true;
    function View() {
      if (fail) throw new Error("failed");
      return <p>recovered</p>;
    }
    render(<section aria-labelledby="region-heading">
      <h2 id="region-heading">Results</h2>
      <FeatureErrorBoundary label="Results"><View /></FeatureErrorBoundary>
    </section>);
    const region = screen.getByRole("region", { name: "Results" });
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("recovered")).toBeTruthy();
    expect(document.activeElement).toBe(region);
    expect(region.hasAttribute("tabindex")).toBe(false);
  });

  it("keeps focus on retry when rendering fails again", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<FeatureErrorBoundary label="Results"><ThrowValue value={new Error("failed")} /></FeatureErrorBoundary>);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Try again" }));
  });

  it("focuses the restored main landmark when restarting the application", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let fail = true;
    function App() {
      if (fail) throw new Error("failed");
      return <main aria-label="Workspace" tabIndex={-1}>Recovered workspace</main>;
    }
    render(<FeatureErrorBoundary label="Workspace" retryLabel="Restart workspace"><App /></FeatureErrorBoundary>);
    fail = false;
    await user.click(screen.getByRole("button", { name: "Restart workspace" }));
    expect(document.activeElement).toBe(screen.getByRole("main", { name: "Workspace" }));
  });

  it("does not override focus placed by the recovered view", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let fail = true;
    function App() {
      if (fail) throw new Error("failed");
      return <main aria-label="Workspace"><input autoFocus aria-label="Recovered input" /></main>;
    }
    render(<FeatureErrorBoundary label="Workspace"><App /></FeatureErrorBoundary>);
    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Recovered input" }));
  });

  it("keeps state owned above a failed view boundary", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Owner() {
      const [count, setCount] = useState(0);
      const [failed, setFailed] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setCount((value) => value + 1)}>
            Increment owner
          </button>
          <button type="button" onClick={() => setFailed(true)}>
            Fail view
          </button>
          <output aria-label="Owner count">{count}</output>
          <FeatureErrorBoundary label="Owned view">
            {failed ? <ThrowValue value={new Error("View failed")} /> : <p>view</p>}
          </FeatureErrorBoundary>
        </>
      );
    }

    render(<Owner />);
    await user.click(screen.getByRole("button", { name: "Increment owner" }));
    await user.click(screen.getByRole("button", { name: "Fail view" }));
    expect(screen.getByRole("status", { name: "Owner count" }).textContent)
      .toBe("1");
    expect(screen.getByText("Owned view could not be displayed.")).toBeTruthy();
  });
});
