// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CopyValueButton } from "../../../src/ui/CopyValueButton";

afterEach(cleanup);

describe("CopyValueButton", () => {
  it("ignores a copy result after its value changes", async () => {
    const user = userEvent.setup();
    let settleFirst!: () => void;
    const writeText = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => {
        settleFirst = resolve;
      }))
      .mockResolvedValueOnce(undefined);
    installClipboard(writeText);
    const view = render(<CopyValueButton value="first" label="value" />);

    await user.click(copyButton());
    view.rerender(<CopyValueButton value="second" label="value" />);
    view.rerender(<CopyValueButton value="first" label="value" />);
    await act(async () => {
      settleFirst();
      await Promise.resolve();
    });
    expect(copyButton().textContent).toBe("Copy");
    view.rerender(<CopyValueButton value="second" label="value" />);
    await user.click(copyButton());

    expect(writeText.mock.calls).toEqual([["first"], ["second"]]);
    await waitFor(() => expect(copyButton().textContent).toBe("Copied"));
    view.rerender(<CopyValueButton value="first" label="value" />);
    expect(copyButton().textContent).toBe("Copy");
    view.rerender(<CopyValueButton value="second" label="value" />);
    expect(copyButton().textContent).toBe("Copy");
  });

  it("keeps the latest overlapping attempt result", async () => {
    const user = userEvent.setup();
    let settleFirst!: () => void;
    let rejectSecond!: (reason: Error) => void;
    const writeText = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((resolve) => {
        settleFirst = resolve;
      }))
      .mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
        rejectSecond = reject;
      }));
    installClipboard(writeText);
    render(<CopyValueButton value="same" label="value" />);

    await user.click(copyButton());
    await user.click(copyButton());
    act(() => rejectSecond(new Error("denied")));
    await waitFor(() => expect(copyButton().textContent).toBe("Copy failed"));
    await act(async () => {
      settleFirst();
      await Promise.resolve();
    });
    expect(copyButton().textContent).toBe("Copy failed");
  });
});

function copyButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>("button", { name: "Copy value" });
}

function installClipboard(writeText: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText }
  });
}
