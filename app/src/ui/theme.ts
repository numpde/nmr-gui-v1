export type ThemeMode = "dark" | "light" | "system";

export const THEME_KEY = "theme";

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

function readStoredTheme(): ThemeMode | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return parseThemeSetting(window.localStorage.getItem(THEME_KEY));
  } catch {
    // Ignore localStorage failures and fallback to system mode.
  }

  return null;
}

export function readThemeSetting(): ThemeMode | null {
  return readStoredTheme();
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

export function applyTheme(mode: ThemeMode): void {
  if (typeof document === "undefined") {
    return;
  }

  const documentClassList = document.documentElement.classList;
  documentClassList.remove("dark-mode", "light-mode");
  documentClassList.add(`${effectiveTheme(mode)}-mode`);
}

export function setTheme(mode: ThemeMode): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(THEME_KEY, mode);
    }
  } catch {
    // Ignore storage failures, still honor user intent for this session.
  }

  applyTheme(mode);
}

export function getCurrentTheme(): "dark" | "light" {
  if (typeof document === "undefined") {
    return resolveTheme();
  }

  return document.documentElement.classList.contains("dark-mode")
    ? "dark"
    : "light";
}

export function initTheme(): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const mode = readStoredTheme() ?? "system";
  applyTheme(mode);

  window.addEventListener("storage", (event) => {
    if (event.key === THEME_KEY || event.key === null) {
      applyTheme(parseThemeSetting(event.newValue) ?? "system");
    }
  });

  const query = getPrefersDarkMediaQuery();
  if (query === null) {
    return;
  }

  const onSystemThemeChange = () => {
    const currentMode = readStoredTheme() ?? "system";
    if (currentMode === "system") {
      applyTheme(currentMode);
    }
  };

  query.addEventListener("change", onSystemThemeChange);
}

export function resolveTheme(): "dark" | "light" {
  return effectiveTheme(readStoredTheme() ?? "system");
}
