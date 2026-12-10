// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import type { ThemeController } from "../../../src/ui/theme";

const source = readFileSync("src/theme.js", "utf8");

function openTheme(dark: boolean, mediaFailure?: Error) {
  const document = globalThis.document.implementation.createHTMLDocument();
  const media = Object.assign(new EventTarget(), { matches: dark });
  const events = new EventTarget();
  const window = {
    localStorage,
    matchMedia: () => {
      if (mediaFailure) throw mediaFailure;
      return media;
    },
    addEventListener: events.addEventListener.bind(events),
    __NMR_GUI_THEME__: undefined as ThemeController | undefined
  };
  runInNewContext(source, { window, document });
  return { theme: window.__NMR_GUI_THEME__!, media, events, document };
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it.each([
  [null, true, "system", "dark"],
  ["invalid", true, "system", "dark"],
  ["system", false, "system", "light"],
  ["light", true, "light", "light"],
  ["dark", false, "dark", "dark"]
] as const)("applies saved %s with system dark=%s before any application module", (saved, dark, mode, effective) => {
  if (saved !== null) localStorage.setItem("theme", saved);
  const opened = openTheme(dark);
  expect(opened.theme.read()).toBe(mode);
  expect(opened.document.documentElement.className).toBe(`${effective}-mode`);
});

it("owns stored, cleared and system changes in the same live state", () => {
  const { theme, media, events, document } = openTheme(false);
  const changed = vi.fn();
  const unsubscribe = theme.subscribe(changed);
  localStorage.setItem("theme", "dark");
  events.dispatchEvent(new StorageEvent("storage", { key: "theme", storageArea: localStorage }));
  expect(theme.read()).toBe("dark");
  expect(document.documentElement.classList.contains("dark-mode")).toBe(true);
  localStorage.clear();
  events.dispatchEvent(new StorageEvent("storage", { key: null, storageArea: localStorage }));
  expect(theme.read()).toBe("system");
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  expect(document.documentElement.classList.contains("dark-mode")).toBe(true);
  expect(changed).toHaveBeenCalledTimes(2);
  unsubscribe();
  theme.set("light");
  expect(changed).toHaveBeenCalledTimes(2);
});

it("keeps a selected theme live when storage is unavailable and the system changes", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("storage unavailable"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("storage unavailable");
  });
  const { theme, media, document } = openTheme(true);
  expect(document.documentElement.classList.contains("dark-mode")).toBe(true);
  theme.set("light");
  media.matches = false;
  media.dispatchEvent(new Event("change"));
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  expect(theme.read()).toBe("light");
  expect(document.documentElement.classList.contains("light-mode")).toBe(true);
});

it("keeps explicit theme selection available when system-color detection fails", () => {
  const { theme, document } = openTheme(false, new Error("System color detection unavailable"));
  expect(document.documentElement.classList.contains("light-mode")).toBe(true);
  theme.set("dark");
  expect(document.documentElement.classList.contains("dark-mode")).toBe(true);
});
