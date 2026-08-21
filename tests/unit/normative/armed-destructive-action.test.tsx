// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ArmedDestructiveAction } from "../../../src/ui/ArmedDestructiveAction";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ArmedDestructiveAction", () => {
  it("commits only on the second activation of the same control", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ArmedDestructiveAction
        label="Delete Job"
        confirmationLabel="Delete Job?"
        onConfirm={onConfirm}
      />
    );

    const button = screen.getByRole("button", { name: "Delete Job" });
    await user.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(button);
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("disarms on Escape and when the arming window expires", () => {
    vi.useFakeTimers();
    const onConfirm = vi.fn();
    render(
      <ArmedDestructiveAction
        label="Delete Job"
        confirmationLabel="Delete Job?"
        onConfirm={onConfirm}
      />
    );

    const button = screen.getByRole("button", { name: "Delete Job" });
    fireEvent.click(button);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();

    fireEvent.click(button);
    act(() => vi.advanceTimersByTime(2500));
    expect(screen.getByRole("button", { name: "Delete Job" })).toBeTruthy();
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Delete Job?" })).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("treats activation after blur as a new first activation", () => {
    const onConfirm = vi.fn();
    render(
      <ArmedDestructiveAction
        label="Delete Job"
        confirmationLabel="Delete Job?"
        onConfirm={onConfirm}
      />
    );

    const button = screen.getByRole("button", { name: "Delete Job" });
    fireEvent.click(button);
    fireEvent.blur(button);
    fireEvent.click(button);

    expect(screen.getByRole("button", { name: "Delete Job?" })).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("disarms when disabled", () => {
    const onConfirm = vi.fn();
    const view = render(
      <ArmedDestructiveAction
        label="Delete Job"
        confirmationLabel="Delete Job?"
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete Job" }));

    view.rerender(
      <ArmedDestructiveAction
        label="Delete Job"
        confirmationLabel="Delete Job?"
        disabled
        onConfirm={onConfirm}
      />
    );
    view.rerender(
      <ArmedDestructiveAction
        label="Delete Job"
        confirmationLabel="Delete Job?"
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete Job" }));

    expect(screen.getByRole("button", { name: "Delete Job?" })).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
