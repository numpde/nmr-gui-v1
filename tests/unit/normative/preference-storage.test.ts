// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  readStoredPreference,
  subscribeStoredPreference,
  writeStoredPreference
} from "../../../src/ui/preference-storage";

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("preference storage", () => {
  it("reads and writes through the browser preference boundary", () => {
    expect(readStoredPreference("setting")).toBeNull();
    writeStoredPreference("setting", "chosen");
    expect(readStoredPreference("setting")).toBe("chosen");
  });

  it("contains unavailable browser storage without losing live behavior", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    expect(readStoredPreference("setting")).toBeNull();
    expect(() => writeStoredPreference("setting", "chosen")).not.toThrow();
  });

  it("subscribes only to the exact localStorage key and clear events", () => {
    const changed = vi.fn();
    const unsubscribe = subscribeStoredPreference("setting", changed);
    fireStorage("other", localStorage);
    fireStorage("setting", sessionStorage);
    expect(changed).not.toHaveBeenCalled();
    fireStorage("setting", localStorage);
    fireStorage(null, localStorage);
    expect(changed).toHaveBeenCalledTimes(2);
    unsubscribe();
    fireStorage("setting", localStorage);
    expect(changed).toHaveBeenCalledTimes(2);
  });
});

function fireStorage(key: string | null, storageArea: Storage): void {
  window.dispatchEvent(new StorageEvent("storage", { key, storageArea }));
}
