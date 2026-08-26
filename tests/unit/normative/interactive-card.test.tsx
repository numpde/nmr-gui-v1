// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";

afterEach(cleanup);

describe("InteractiveCard", () => {
  it("activates a touch tap when pointerleave follows pointerup", () => {
    const onActivate = vi.fn();
    const { container, getByText } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.pointerDown(card, touchPointer({ clientX: 40, clientY: 40 }));
    fireEvent.pointerUp(card, touchPointer({ clientX: 40, clientY: 40 }));
    fireEvent.pointerLeave(card, touchPointer({ clientX: 40, clientY: 40 }));
    fireEvent.click(getByText("Analysis"), { clientX: 40, clientY: 40 });

    expect(onActivate).toHaveBeenCalledOnce();
  });

  it("does not activate after the pointer moves beyond the tap tolerance", () => {
    const onActivate = vi.fn();
    const { container, getByText } = renderCard(onActivate);
    const card = requireCard(container);

    fireEvent.pointerDown(card, touchPointer({ clientX: 40, clientY: 40 }));
    fireEvent.pointerMove(card, touchPointer({ clientX: 50, clientY: 40 }));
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
    fireEvent.pointerLeave(card, touchPointer({ clientX: 40, clientY: 40 }));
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
