// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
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
      "Result preview failed."
    );
    expect(screen.getByRole("alert").textContent).toContain("Renderer failed");
    expect(screen.getByText("outside sibling")).toBeTruthy();
  });

  it("normalizes a non-Error thrown value", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <FeatureErrorBoundary label="Malformed failure">
        <ThrowValue value="plain failure" />
      </FeatureErrorBoundary>
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "A component threw a non-Error value."
    );
  });

  it("contains a null thrown value", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    render(
      <FeatureErrorBoundary label="Null failure">
        <ThrowValue value={null} />
      </FeatureErrorBoundary>
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Null failure failed."
    );
  });
});
