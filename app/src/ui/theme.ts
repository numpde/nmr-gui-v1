import { createPublishedStateController } from "./published-state-controller";
import {
  readStoredPreference,
  subscribeStoredPreference,
  writeStoredPreference
} from "./preference-storage";

export type ThemeMode = "dark" | "light" | "system";

export const THEME_KEY = "theme";
const themeMode = createPublishedStateController<ThemeMode>("system");
let initialized = false;

function getPrefersDarkMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.matchMedia("(prefers-color-scheme: dark)");
  } catch {
    return null;
  }
}

function isDarkPreferred(): boolean {
  return getPrefersDarkMediaQuery()?.matches ?? false;
}

function readStoredTheme(): ThemeMode {
  return parseThemeSetting(readStoredPreference(THEME_KEY)) ?? "system";
}

export function readThemeSetting(): ThemeMode {
  return themeMode.read();
}

export function subscribeThemeSetting(listener: () => void): () => void {
  return themeMode.subscribe(listener);
}

export function parseThemeSetting(value: string | null): ThemeMode | null {
  if (value === "light" || value === "dark" || value === "system") {
    return value;
  }

  return null;
}

function effectiveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "system") {
    return isDarkPreferred() ? "dark" : "light";
  }

  return mode;
}

function applyTheme(mode: ThemeMode): void {
  if (typeof document === "undefined") {
    return;
  }

  const documentClassList = document.documentElement.classList;
  documentClassList.remove("dark-mode", "light-mode");
  documentClassList.add(`${effectiveTheme(mode)}-mode`);
}

export function setTheme(mode: ThemeMode): void {
  publishTheme(mode);
  writeStoredPreference(THEME_KEY, mode);
}

export function initTheme(): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  if (initialized) return;
  initialized = true;
  publishTheme(readStoredTheme());
  subscribeStoredPreference(THEME_KEY, () => publishTheme(readStoredTheme()));

  const query = getPrefersDarkMediaQuery();
  if (query === null) {
    return;
  }

  const onSystemThemeChange = () => {
    const currentMode = themeMode.read();
    if (currentMode === "system") {
      applyTheme(currentMode);
    }
  };

  query.addEventListener("change", onSystemThemeChange);
}

function publishTheme(mode: ThemeMode): void {
  themeMode.publish(mode);
  applyTheme(mode);
}
