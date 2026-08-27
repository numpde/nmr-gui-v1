// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { IdentityColorKeyControl } from "../../../src/ui/IdentityColorKeyControl";

afterEach(cleanup);

describe("IdentityColorKeyControl", () => {
  it("owns mixed input, rapid requests, and keyboard endpoints", async () => {
    render(<ControlledColorKey />);
    const slider = screen.getByRole("slider", { name: "Card color key" });

    const wheelWasNotCancelled = fireEvent(slider, new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: 1
    }));
    expect(wheelWasNotCancelled).toBe(false);
    await waitFor(() => {
      expect(slider.getAttribute("aria-valuenow")).toBe("4");
    });
    fireEvent.wheel(slider, { deltaY: 1 });
    fireEvent.wheel(slider, { deltaY: 1 });
    await waitFor(() => {
      expect(slider.getAttribute("aria-valuenow")).toBe("12");
    });
    act(() => {
      slider.dispatchEvent(new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowRight"
      }));
      slider.dispatchEvent(new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: 1
      }));
    });
    await waitFor(() => {
      expect(slider.getAttribute("aria-valuenow")).toBe("17");
    });

    pressKey(slider, "End");
    expect(slider.getAttribute("aria-valuenow")).toBe("359");
    pressKey(slider, "ArrowUp");
    expect(slider.getAttribute("aria-valuenow")).toBe("359");
    pressKey(slider, "Home");
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
    pressKey(slider, "ArrowDown");
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
  });

  it("does not publish queued input over a newer authoritative value", async () => {
    render(<ExternallyControlledColorKey />);
    const slider = screen.getByRole("slider", { name: "Card color key" });

    fireEvent.wheel(slider, { deltaY: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Replace key" }));

    await waitFor(() => {
      expect(slider.getAttribute("aria-valuenow")).toBe("72");
    });
    expect(screen.getByRole("status").textContent).toBe("Not committed");
  });
});

function pressKey(element: HTMLElement, key: string): void {
  fireEvent.keyDown(element, { key });
  fireEvent.keyUp(element, { key });
}

function ControlledColorKey() {
  const [key, setKey] = useState(0);
  return <IdentityColorKeyControl value={key} onChange={setKey} />;
}

function ExternallyControlledColorKey() {
  const [key, setKey] = useState(0);
  const [committed, setCommitted] = useState<number | null>(null);
  const commit = useCallback((value?: number) => {
    if (value !== undefined) setCommitted(value);
  }, []);
  return <>
    <IdentityColorKeyControl
      value={key}
      onChange={(value) => setKey(value)}
      onCommit={commit}
    />
    <button type="button" onClick={() => setKey(72)}>Replace key</button>
    <output role="status">{committed ?? "Not committed"}</output>
  </>;
}
