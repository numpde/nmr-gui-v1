export type ThemeMode = "dark" | "light" | "system";

export type ThemeController = Readonly<{
  read: () => ThemeMode;
  set: (mode: ThemeMode) => void;
  subscribe: (listener: () => void) => () => void;
}>;

declare global {
  interface Window {
    __NMR_GUI_THEME__: ThemeController;
  }
}

export function readThemeSetting(): ThemeMode {
  return window.__NMR_GUI_THEME__.read();
}

export function subscribeThemeSetting(listener: () => void): () => void {
  return window.__NMR_GUI_THEME__.subscribe(listener);
}

export function setTheme(mode: ThemeMode): void {
  window.__NMR_GUI_THEME__.set(mode);
}
