// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  useTabLocalRecoveryGuard
} from "../../../src/features/workspace/use-tab-local-recovery-guard";

function unloadEvent(): Event {
  return new Event("beforeunload", { cancelable: true });
}

function expectGuarded(): Event {
  const event = unloadEvent();
  expect(window.dispatchEvent(event)).toBe(false);
  expect(event.defaultPrevented).toBe(true);
  return event;
}

function expectUnguarded(): Event {
  const event = unloadEvent();
  expect(window.dispatchEvent(event)).toBe(true);
  expect(event.defaultPrevented).toBe(false);
  return event;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("tab-local recovery guard", () => {
  it("does not attach when recovery is absent on mount", () => {
    const add = vi.spyOn(window, "addEventListener");
    const { unmount } = renderHook(() => useTabLocalRecoveryGuard(false));

    expect(add).not.toHaveBeenCalledWith(
      "beforeunload",
      expect.any(Function)
    );
    expectUnguarded();
    unmount();
  });

  it("guards unload when recovery is required on mount", () => {
    const { unmount } = renderHook(() => useTabLocalRecoveryGuard(true));

    expectGuarded();
    unmount();
  });

  it("removes the guard when required changes from true to false", () => {
    const { rerender, unmount } = renderHook(
      ({ required }) => useTabLocalRecoveryGuard(required),
      { initialProps: { required: true } }
    );
    expectGuarded();

    rerender({ required: false });

    expectUnguarded();
    unmount();
  });

  it("installs the guard when required changes from false to true", () => {
    const { rerender, unmount } = renderHook(
      ({ required }) => useTabLocalRecoveryGuard(required),
      { initialProps: { required: false } }
    );
    expectUnguarded();

    rerender({ required: true });

    expectGuarded();
    unmount();
  });

  it("arms synchronously before any rerender", () => {
    const { result, unmount } = renderHook(() =>
      useTabLocalRecoveryGuard(false)
    );

    act(() => result.current());

    expectGuarded();
    unmount();
  });

  it("makes repeated arm calls idempotent", () => {
    const add = vi.spyOn(window, "addEventListener");
    const { result, unmount } = renderHook(() =>
      useTabLocalRecoveryGuard(false)
    );

    act(() => {
      result.current();
      result.current();
    });

    expect(add.mock.calls.filter(([event]) => event === "beforeunload"))
      .toHaveLength(1);
    unmount();
  });

  it("preserves an armed listener when recovery becomes required", () => {
    const add = vi.spyOn(window, "addEventListener");
    const { result, rerender, unmount } = renderHook(
      ({ required }) => useTabLocalRecoveryGuard(required),
      { initialProps: { required: false } }
    );
    act(() => result.current());

    rerender({ required: true });

    expect(add.mock.calls.filter(([event]) => event === "beforeunload"))
      .toHaveLength(1);
    expectGuarded();
    unmount();
  });

  it("removes an imperative arm when recovery remains absent", () => {
    const { result, rerender, unmount } = renderHook(
      ({ required, revision }) => {
        void revision;
        return useTabLocalRecoveryGuard(required);
      },
      { initialProps: { required: false, revision: 0 } }
    );
    act(() => result.current());
    expectGuarded();

    rerender({ required: false, revision: 1 });

    expectUnguarded();
    unmount();
  });

  it("removes an imperatively armed listener on unmount", () => {
    const { result, unmount } = renderHook(() =>
      useTabLocalRecoveryGuard(false)
    );
    act(() => result.current());

    unmount();

    expectUnguarded();
  });

  it("keeps listener ownership independent between hook instances", () => {
    const first = renderHook(() => useTabLocalRecoveryGuard(false));
    const second = renderHook(() => useTabLocalRecoveryGuard(false));
    act(() => {
      first.result.current();
      second.result.current();
    });
    first.unmount();

    expectGuarded();
    second.unmount();
    expectUnguarded();
  });

  it("keeps arm identity stable across rerenders", () => {
    const { result, rerender, unmount } = renderHook(
      ({ required }) => useTabLocalRecoveryGuard(required),
      { initialProps: { required: false } }
    );
    const first = result.current;

    rerender({ required: true });

    expect(result.current).toBe(first);
    unmount();
  });

  it("applies the established cancelable-event return-value behavior", () => {
    const { unmount } = renderHook(() => useTabLocalRecoveryGuard(true));
    const event = expectGuarded();

    expect((event as BeforeUnloadEvent).returnValue).toBe(false);
    unmount();
  });
});
