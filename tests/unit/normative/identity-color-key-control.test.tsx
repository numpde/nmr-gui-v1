// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { IdentityColorKeyControl } from "../../../src/ui/IdentityColorKeyControl";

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
    expect(slider.getAttribute("aria-valuenow")).toBe("17");

    fireEvent.keyDown(slider, { key: "End" });
    expect(slider.getAttribute("aria-valuenow")).toBe("359");
    fireEvent.keyDown(slider, { key: "ArrowUp" });
    expect(slider.getAttribute("aria-valuenow")).toBe("359");
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
    fireEvent.keyDown(slider, { key: "ArrowDown" });
    expect(slider.getAttribute("aria-valuenow")).toBe("0");
  });
});

function ControlledColorKey() {
  const [key, setKey] = useState(0);
  return <IdentityColorKeyControl value={key} onChange={setKey} />;
}
