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
    expect(button.classList.contains("destructive-action")).toBe(true);
    expect(button.title).toBe("Delete Job");
    expect(button.classList.contains("armed-destructive-action")).toBe(false);
    await user.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.title).toBe("Delete Job?");
    expect(button.classList.contains("armed-destructive-action")).toBe(true);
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

  it("disarms locally when blocked and stays focusable", () => {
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
        blocked
        label="Delete Job"
        confirmationLabel="Delete Job?"
        onConfirm={onConfirm}
      />
    );
    const button = screen.getByRole("button", { name: "Delete Job" });
    button.focus();
    fireEvent.click(button);

    expect(button).toBe(document.activeElement);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("uses an external armed state without duplicating it locally", () => {
    vi.useFakeTimers();
    const onArm = vi.fn();
    const onDisarm = vi.fn();
    const onConfirm = vi.fn();
    const view = render(
      <ArmedDestructiveAction
        armed={false}
        label="Cancel Job"
        confirmationLabel="Cancel Job?"
        onArm={onArm}
        onDisarm={onDisarm}
        onConfirm={onConfirm}
      />
    );

    const button = screen.getByRole("button", { name: "Cancel Job" });
    fireEvent.blur(button);
    fireEvent.keyDown(button, { key: "Escape" });
    expect(onDisarm).not.toHaveBeenCalled();

    fireEvent.click(button);
    expect(onArm).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();

    view.rerender(
      <ArmedDestructiveAction
        armed
        blocked
        label="Cancel Job"
        confirmationLabel="Cancel Job?"
        onArm={onArm}
        onDisarm={onDisarm}
        onConfirm={onConfirm}
      />
    );
    const blocked = screen.getByRole("button", { name: "Cancel Job?" });
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    expect(blocked.hasAttribute("disabled")).toBe(false);
    fireEvent.click(blocked);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onDisarm).not.toHaveBeenCalled();
    fireEvent.keyDown(blocked, { key: "Escape" });
    expect(onDisarm).toHaveBeenCalledOnce();

    view.rerender(
      <ArmedDestructiveAction
        armed
        label="Cancel Job"
        confirmationLabel="Cancel Job?"
        onArm={onArm}
        onDisarm={onDisarm}
        onConfirm={onConfirm}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel Job?" }));
    expect(onConfirm).toHaveBeenCalledOnce();

    act(() => vi.advanceTimersByTime(2500));
    expect(onDisarm).toHaveBeenCalledOnce();
  });
});
