// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { principalRef } from "../helpers/public-api-refs";
import {
  type IdentityColorPreferenceScope,
  useIdentityColorKey
} from "../../../src/ui/identity-color-preference";

const firstScope: IdentityColorPreferenceScope = {
  apiOrigin: "https://api.example.test",
  principalRef: principalRef("principal:user:first")
};
const secondScope: IdentityColorPreferenceScope = {
  apiOrigin: "https://api.example.test",
  principalRef: principalRef("principal:user:second")
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

describe("identity color preference", () => {
  it("retains and synchronizes each user's key", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const renderedKeys: number[] = [];
    const view = render(
      <PreferenceProbe scope={firstScope} renderedKeys={renderedKeys} />
    );

    expect(screen.getByRole("status").textContent).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    act(() => vi.advanceTimersByTime(100));
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    act(() => vi.advanceTimersByTime(100));
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    expect(screen.getByRole("status").textContent).toBe("3");
    expect(storedKeys()).toEqual([]);
    act(() => vi.advanceTimersByTime(149));
    expect(setItem).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(setItem).toHaveBeenCalledTimes(1);
    const firstStorageKey = onlyStoredKey();
    expect(firstStorageKey).toBe(
      "v1b.identity-color-key:" + JSON.stringify([
        firstScope.apiOrigin,
        firstScope.principalRef
      ])
    );
    expect(localStorage.getItem(firstStorageKey)).toBe("3");

    renderedKeys.length = 0;
    view.rerender(
      <PreferenceProbe scope={secondScope} renderedKeys={renderedKeys} />
    );
    expect(screen.getByRole("status").textContent).toBe("0");
    expect(renderedKeys).not.toContain(3);
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    expect(setItem).toHaveBeenCalledTimes(1);
    view.rerender(
      <PreferenceProbe scope={firstScope} renderedKeys={renderedKeys} />
    );
    expect(setItem).toHaveBeenCalledTimes(2);
    const secondStorageKey = storedKeys().find((key) => key !== firstStorageKey);
    if (secondStorageKey === undefined) {
      throw new Error("Missing second user's stored color key.");
    }
    expect(screen.getByRole("status").textContent).toBe("3");
    fireEvent.click(screen.getByRole("button", { name: "Advance key" }));
    expect(screen.getByRole("status").textContent).toBe("4");
    setItem.mockClear();
    localStorage.setItem(firstStorageKey, "72");
    fireEvent(window, new StorageEvent("storage", {
      key: firstStorageKey,
      newValue: "72",
      storageArea: localStorage
    }));
    expect(screen.getByRole("status").textContent).toBe("72");
    setItem.mockClear();
    act(() => vi.advanceTimersByTime(150));
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.getItem(firstStorageKey)).toBe("72");

    localStorage.setItem(secondStorageKey, "invalid");
    view.rerender(
      <PreferenceProbe scope={secondScope} renderedKeys={renderedKeys} />
    );
    expect(screen.getByRole("status").textContent).toBe("0");
  });
});

function onlyStoredKey(): string {
  const keys = storedKeys();
  if (keys.length !== 1) throw new Error("Expected one stored color key.");
  return keys[0]!;
}

function storedKeys(): string[] {
  return Array.from(
    { length: localStorage.length },
    (_, index) => localStorage.key(index)
  ).filter((key): key is string => key !== null);
}

function PreferenceProbe({
  scope,
  renderedKeys
}: Readonly<{
  scope: IdentityColorPreferenceScope;
  renderedKeys: number[];
}>) {
  const [key, setKey] = useIdentityColorKey(scope);
  renderedKeys.push(key);
  return <>
    <output role="status">{key}</output>
    <button type="button" onClick={() => setKey(key + 1)}>Advance key</button>
  </>;
}
