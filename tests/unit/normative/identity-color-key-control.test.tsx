// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { IdentityColorKeyControl } from "../../../src/ui/IdentityColorKeyControl";

describe("IdentityColorKeyControl", () => {
  it("owns wheel input and honors slider keyboard endpoints", async () => {
    render(<ControlledColorKey />);
    const slider = screen.getByRole("slider", { name: "Card color key" });

    const wheelWasNotCancelled = fireEvent(slider, new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: 1
    }));
    expect(wheelWasNotCancelled).toBe(false);
    await waitFor(() => {
      expect(slider.getAttribute("aria-valuenow")).toBe("6");
    });
    fireEvent.wheel(slider, { deltaY: 1 });
    fireEvent.wheel(slider, { deltaY: 1 });
    await waitFor(() => {
      expect(slider.getAttribute("aria-valuenow")).toBe("18");
    });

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
