// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useDescriptionDraft } from "../../../src/features/workspace/use-description-draft";

afterEach(cleanup);

describe("selected resource description text", () => {
  it("follows saved observations until edited, then resets to the latest value", () => {
    const { result, rerender } = renderHook(({ saved }) => useDescriptionDraft(saved), {
      initialProps: { saved: "Original" }
    });
    rerender({ saved: "Refreshed" });
    expect(result.current.draft).toBe("Refreshed");
    act(() => result.current.changeDraft("My edit"));
    rerender({ saved: "Another user's edit" });
    expect(result.current.draft).toBe("My edit");
    expect(result.current.remoteChanged).toBe(true);
    act(() => result.current.resetDraft());
    expect(result.current.draft).toBe("Another user's edit");
    expect(result.current.changed).toBe(false);
    expect(result.current.remoteChanged).toBe(false);
  });

  it("preserves newer local text when an earlier save settles", () => {
    const { result, rerender } = renderHook(({ saved }) => useDescriptionDraft(saved), {
      initialProps: { saved: "Original" }
    });
    act(() => result.current.changeDraft("Submitted"));
    act(() => result.current.changeDraft("Newer text"));
    rerender({ saved: "Submitted" });
    expect(result.current.draft).toBe("Newer text");
    expect(result.current.changed).toBe(true);
    rerender({ saved: "Newer text" });
    expect(result.current.changed).toBe(false);
    rerender({ saved: "Subsequent refresh" });
    expect(result.current.draft).toBe("Subsequent refresh");
  });

  it("restores an unsent resource draft with its original edit base", () => {
    const drafts = new Map();
    const first = renderHook(() => useDescriptionDraft("Original", { drafts, key: "resource" }));
    act(() => first.result.current.changeDraft("Unsent"));
    first.unmount();

    const reopened = renderHook(() => useDescriptionDraft("Changed remotely", { drafts, key: "resource" }));
    expect(reopened.result.current.draft).toBe("Unsent");
    expect(reopened.result.current.remoteChanged).toBe(true);
    act(() => reopened.result.current.resetDraft());
    expect(reopened.result.current.draft).toBe("Changed remotely");
    expect(drafts.size).toBe(0);
  });
});
