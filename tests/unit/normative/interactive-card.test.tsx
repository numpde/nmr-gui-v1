// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("InteractiveCard", () => {
  it("focuses activation while accepting a touch tap followed by pointerleave", () => {
    const onActivate = vi.fn();
    const { container, getByRole, getByText } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.pointerDown(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBe("true");
    fireEvent.pointerUp(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBeUndefined();
    fireEvent.pointerLeave(card, touchPointer({ clientX: 40, clientY: 40 }));
    fireEvent.click(getByText("Analysis"), { clientX: 40, clientY: 40 });

    expect(onActivate).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(getByRole("button", {
      name: "Select Analysis"
    }));
    expect(card.dataset.pressed).toBe("true");
  });

  it("keeps feedback visible after activation updates the card", () => {
    vi.useFakeTimers();
    const flushAnimationFrame = captureAnimationFrame();
    const { container, getByRole } = render(<StatefulCard />);
    const card = requireCard(container);
    const activation = getByRole("button", {
      name: "Select Analysis"
    });
    if (!(activation instanceof HTMLButtonElement)) {
      throw new Error("InteractiveCard activation owner is not a button.");
    }

    expect(card.querySelector(":scope > [data-card-activation]"))
      .toBe(activation);
    fireEvent.click(activation);

    expect(card.getAttribute("aria-current")).toBe("true");
    expect(activation.disabled).toBe(true);
    expect(card.dataset.pressed).toBe("true");
    act(() => vi.advanceTimersByTime(150));
    expect(card.dataset.pressed).toBe("true");
    flushAnimationFrame();
    act(() => vi.advanceTimersByTime(99));
    expect(card.dataset.pressed).toBe("true");
    act(() => vi.advanceTimersByTime(1));
    expect(card.dataset.pressed).toBeUndefined();
  });

  it("keeps a new physical press independent of prior feedback", () => {
    vi.useFakeTimers();
    const flushAnimationFrame = captureAnimationFrame();
    const onActivate = vi.fn();
    const { container, getByRole } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.click(getByRole("button", { name: "Select Analysis" }));
    flushAnimationFrame();
    act(() => vi.advanceTimersByTime(50));
    fireEvent.pointerDown(card, touchPointer({ clientX: 40, clientY: 40 }));
    act(() => vi.advanceTimersByTime(50));
    expect(card.dataset.pressed).toBe("true");

    fireEvent.pointerCancel(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBeUndefined();
  });

  it("does not activate after the pointer moves beyond the tap tolerance", () => {
    const onActivate = vi.fn();
    const { container, getByText } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.pointerDown(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBe("true");
    fireEvent.pointerMove(card, touchPointer({ clientX: 50, clientY: 40 }));
    expect(card.dataset.pressed).toBeUndefined();
    fireEvent.pointerUp(card, touchPointer({ clientX: 50, clientY: 40 }));
    fireEvent.pointerLeave(card, touchPointer({ clientX: 50, clientY: 40 }));
    fireEvent.click(getByText("Analysis"), { clientX: 50, clientY: 40 });

    expect(onActivate).not.toHaveBeenCalled();
  });

  it("activates when the card boundary leaves a stationary pointer", () => {
    const onActivate = vi.fn();
    const { container, getByText } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.pointerDown(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBe("true");
    fireEvent.pointerLeave(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBeUndefined();
    fireEvent.pointerUp(card, touchPointer({ clientX: 40, clientY: 40 }));
    fireEvent.click(getByText("Analysis"), { clientX: 40, clientY: 40 });

    expect(onActivate).toHaveBeenCalledOnce();
  });

  it("keeps card actions independent from card activation", () => {
    const onActivate = vi.fn();
    const onAction = vi.fn();
    const { getByRole } = render(
      <InteractiveCard
        reference={null}
        activation={{
          label: "Select Analysis",
          disabled: false,
          selected: false,
          onActivate
        }}
        heading={<span>Analysis</span>}
        actions={<button type="button" onClick={onAction}>Remove</button>}
      />
    );

    fireEvent.click(getByRole("button", { name: "Remove" }));

    expect(onAction).toHaveBeenCalledOnce();
    expect(onActivate).not.toHaveBeenCalled();
  });
});

function renderCard(onActivate: () => void) {
  return render(
    <InteractiveCard
        reference={null}
      activation={{
        label: "Select Analysis",
        disabled: false,
        selected: false,
        onActivate
      }}
      heading={<span>Analysis</span>}
    />
  );
}

function StatefulCard() {
  const [selected, setSelected] = useState(false);
  return (
    <InteractiveCard
        reference={null}
      activation={{
        label: "Select Analysis",
        disabled: selected,
        selected,
        onActivate: () => setSelected(true)
      }}
      heading={<span>Analysis</span>}
    />
  );
}

function requireCard(container: HTMLElement): HTMLElement {
  const card = container.querySelector<HTMLElement>("article");
  if (card === null) throw new Error("InteractiveCard did not render an article.");
  return card;
}

function touchPointer({
  clientX,
  clientY
}: Readonly<{
  clientX: number;
  clientY: number;
}>) {
  return {
    button: 0,
    clientX,
    clientY,
    isPrimary: true,
    pointerId: 1,
    pointerType: "touch"
  };
}

function captureAnimationFrame(): () => void {
  let callback: FrameRequestCallback | undefined;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((next) => {
    callback = next;
    return 1;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
    callback = undefined;
  });
  return () => {
    if (callback === undefined) {
      throw new Error("No activation feedback frame was scheduled.");
    }
    const scheduled = callback;
    callback = undefined;
    act(() => scheduled(0));
  };
}
