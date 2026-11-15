// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";

const first = "job:0123456789abcdefghijklmnopqrstuvwxyz";
const second = "job:9876543210zyxwvutsrqponmlkjihgfedcba";
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Card({ value = first, onActivate = vi.fn() }) {
  return <InteractiveCard
    reference={{ value, label: "Job reference" }}
    heading={<strong>Spectrum prediction</strong>}
    activation={{ label: "Select job", selected: false, disabled: false, onActivate }}
  ><p>Analysis</p></InteractiveCard>;
}

describe("card reference inspection", () => {
  it("keeps identity quiet until requested and copies the complete displayed ID", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const onActivate = vi.fn();
    render(<Card onActivate={onActivate} />);
    expect(screen.queryByText(first)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
    const popup = await screen.findByRole("dialog", { name: "Job reference" });
    expect(within(popup).getByLabelText(first).textContent).toBe(first);
    fireEvent.click(within(popup).getByLabelText(first));
    fireEvent.click(within(popup).getByRole("button", { name: "Copy Job reference" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(first));
    expect(onActivate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("stays open while copying and closes only after success", async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    render(<Card />);
    fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
    const popup = await screen.findByRole("dialog", { name: "Job reference" });
    fireEvent.click(within(popup).getByRole("button", { name: "Copy Job reference" }));
    expect(screen.getByRole("dialog")).toBe(popup);
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the full ID available when copying fails", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("Clipboard denied"));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    render(<Card />);
    fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
    const popup = await screen.findByRole("dialog", { name: "Job reference" });
    fireEvent.click(within(popup).getByRole("button", { name: "Copy Job reference" }));
    await within(popup).findByText("Copy failed");
    expect(screen.getByRole("dialog")).toBe(popup);
    expect(within(popup).getByLabelText(first).textContent).toBe(first);
  });

  it("does not let an old copy completion close another entity's popup", async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const view = render(<Card />);
    fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
    const oldPopup = await screen.findByRole("dialog", { name: "Job reference" });
    fireEvent.click(within(oldPopup).getByRole("button", { name: "Copy Job reference" }));
    view.rerender(<Card value={second} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
    const nextPopup = await screen.findByRole("dialog", { name: "Job reference" });
    await act(async () => finish());
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(first));
    expect(screen.getByRole("dialog")).toBe(nextPopup);
    expect(within(nextPopup).getByLabelText(second).textContent).toBe(second);
  });

  it("does not carry an open reference over to a different entity", async () => {
    const view = render(<Card />);
    fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
    await screen.findByRole("dialog", { name: "Job reference" });
    view.rerender(<Card value={second} />);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
    const popup = await screen.findByRole("dialog", { name: "Job reference" });
    expect(within(popup).getByLabelText(second).textContent).toBe(second);
    expect(screen.queryByLabelText(first)).toBeNull();
  });
});
