// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CopyValueButton } from "../../../src/ui/CopyValueButton";

afterEach(cleanup);

describe("CopyValueButton", () => {
  it("writes the current exact value for every activation", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    installClipboard(writeText);
    const original = "  reference:é 🇰🇪\n";
    const values = [original, original, "reference:changed", original];
    const view = render(<CopyValueButton value={original} label="value" />);

    for (const [index, value] of values.entries()) {
      view.rerender(<CopyValueButton value={value} label="value" />);
      const previousWrites = writeText.mock.calls.length;
      if (index < 2) await user.click(copyButton());
      else await user.keyboard(index === 2 ? "{Enter}" : " ");
      expect(writeText.mock.calls.slice(previousWrites)).toEqual([[value]]);
    }
  });

  it.each(["success", "failure"] as const)("ignores an old %s after its value changes", async (outcome) => {
    const user = userEvent.setup();
    let settleFirst!: () => void;
    const writeText = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
        settleFirst = () => outcome === "success" ? resolve() : reject(new Error("old copy denied"));
      }))
      .mockResolvedValueOnce(undefined);
    installClipboard(writeText);
    const onCopied = vi.fn();
    const element = (value: string) => <CopyValueButton value={value} label="value" onCopied={onCopied} />;
    const view = render(element("first"));
    const idleFeedback = copyButton().textContent;

    await user.click(copyButton());
    view.rerender(element("second"));
    view.rerender(element("first"));
    await act(async () => {
      settleFirst();
      await Promise.resolve();
    });
    expect(copyButton().textContent).toBe(idleFeedback);
    expect(onCopied).not.toHaveBeenCalled();
    view.rerender(element("second"));
    await user.click(copyButton());

    expect(writeText.mock.calls).toEqual([["first"], ["second"]]);
    await waitFor(() => expect(onCopied).toHaveBeenCalledTimes(1));
    expect(copyButton().textContent?.trim()).toBeTruthy();
    expect(copyButton().textContent).not.toBe(idleFeedback);
    view.rerender(element("first"));
    expect(copyButton().textContent).toBe(idleFeedback);
    view.rerender(element("second"));
    expect(copyButton().textContent).toBe(idleFeedback);
  });

  it.each(["success", "failure"] as const)("keeps the latest overlapping %s", async (latestOutcome) => {
    const user = userEvent.setup();
    let settleFirst!: () => void;
    let settleSecond!: () => void;
    const writeText = vi.fn()
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
        settleFirst = () => latestOutcome === "success" ? reject(new Error("old copy denied")) : resolve();
      }))
      .mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
        settleSecond = () => latestOutcome === "success" ? resolve() : reject(new Error("latest copy denied"));
      }));
    installClipboard(writeText);
    const onCopied = vi.fn();
    const view = render(<CopyValueButton value="same" label="value" onCopied={onCopied} />);
    const idleFeedback = copyButton().textContent;
    await user.click(copyButton());
    await waitFor(() => expect(onCopied).toHaveBeenCalledTimes(1));
    const copiedFeedback = copyButton().textContent;
    expect(copiedFeedback?.trim()).toBeTruthy();
    expect(copiedFeedback).not.toBe(idleFeedback);
    view.rerender(<CopyValueButton value="reset" label="value" onCopied={onCopied} />);
    view.rerender(<CopyValueButton value="same" label="value" onCopied={onCopied} />);

    await user.click(copyButton());
    await user.click(copyButton());
    const pendingFeedback = copyButton().textContent;
    act(settleSecond);
    await waitFor(() => {
      expect(copyButton().textContent?.trim()).toBeTruthy();
      expect(copyButton().textContent).not.toBe(idleFeedback);
      if (latestOutcome === "success") expect(copyButton().textContent).toBe(copiedFeedback);
      else {
        expect(copyButton().textContent).not.toBe(copiedFeedback);
        expect(copyButton().textContent).not.toBe(pendingFeedback);
      }
    });
    const latestFeedback = copyButton().textContent;
    await act(async () => {
      settleFirst();
      await Promise.resolve();
    });
    expect(copyButton().textContent).toBe(latestFeedback);
    expect(writeText.mock.calls).toEqual([["same"], ["same"], ["same"]]);
    expect(onCopied).toHaveBeenCalledTimes(latestOutcome === "success" ? 2 : 1);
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
