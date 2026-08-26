// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("InteractiveCard", () => {
  it("activates a touch tap when pointerleave follows pointerup", () => {
    vi.useFakeTimers();
    const onActivate = vi.fn();
    const { container, getByText } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.pointerDown(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBe("true");
    fireEvent.pointerUp(card, touchPointer({ clientX: 40, clientY: 40 }));
    expect(card.dataset.pressed).toBeUndefined();
    fireEvent.pointerLeave(card, touchPointer({ clientX: 40, clientY: 40 }));
    fireEvent.click(getByText("Analysis"), { clientX: 40, clientY: 40 });

    expect(onActivate).toHaveBeenCalledOnce();
    expect(card.dataset.pressed).toBe("true");
    act(() => vi.advanceTimersByTime(99));
    expect(card.dataset.pressed).toBe("true");
    act(() => vi.advanceTimersByTime(1));
    expect(card.dataset.pressed).toBeUndefined();
  });

  it("owns activation feedback at the activation button", () => {
    vi.useFakeTimers();
    const onActivate = vi.fn();
    const { container, getByRole } = renderCard(onActivate);
    const card = requireCard(container);
    const activation = getByRole("button", { name: "Select Analysis" });

    expect(card.querySelector(":scope > [data-card-activation]"))
      .toBe(activation);
    fireEvent.click(activation);

    expect(onActivate).toHaveBeenCalledOnce();
    expect(card.dataset.pressed).toBe("true");
  });

  it("keeps a new physical press independent of prior feedback", () => {
    vi.useFakeTimers();
    const onActivate = vi.fn();
    const { container, getByRole } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.click(getByRole("button", { name: "Select Analysis" }));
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
});

function renderCard(onActivate: () => void) {
  return render(
    <InteractiveCard
      activation={{
        label: "Select Analysis",
        disabled: false,
        selected: false,
        onActivate
      }}
    >
      <span>Analysis</span>
    </InteractiveCard>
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
