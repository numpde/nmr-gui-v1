// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark-mode", "light-mode");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("owns stored, cleared, and unpersisted theme changes as one live state", async () => {
  let systemThemeChanged: () => void = () => undefined;
  const media = {
    matches: false,
    addEventListener: (_type: string, listener: () => void) => {
      systemThemeChanged = listener;
    }
  };
  vi.stubGlobal("matchMedia", vi.fn(() => media));
  const theme = await import("../../../src/ui/theme");
  theme.initTheme();

  localStorage.setItem(theme.THEME_KEY, "dark");
  fireStorage(theme.THEME_KEY);
  expect(theme.readThemeSetting()).toBe("dark");
  localStorage.clear();
  fireStorage(null);
  expect(theme.readThemeSetting()).toBe("system");

  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("storage unavailable");
  });

  theme.setTheme("light");
  theme.initTheme();
  media.matches = true;
  systemThemeChanged();

  expect(theme.readThemeSetting()).toBe("light");
  expect(document.documentElement.classList.contains("light-mode")).toBe(true);
});

function fireStorage(key: string | null): void {
  window.dispatchEvent(new StorageEvent("storage", {
    key,
    storageArea: localStorage
  }));
}
