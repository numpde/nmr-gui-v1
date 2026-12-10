// @ts-check
// A classic head script owns the theme before CSS paints and while page modules load.
(function () {
  /** @typedef {import("./ui/theme").ThemeMode} ThemeMode */
  const storageKey = "theme";
  /** @type {Set<() => void>} */
  const listeners = new Set();
  const media = readSystemPreference();
  let mode = readStoredMode();

  /** @returns {MediaQueryList | undefined} */
  function readSystemPreference() {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)");
    } catch {
      return undefined;
    }
  }

  /** @returns {ThemeMode} */
  function readStoredMode() {
    let stored;
    try {
      stored = window.localStorage.getItem(storageKey);
    } catch {
      return "system";
    }
    return stored === "light" || stored === "dark" ? stored : "system";
  }

  function apply() {
    const dark = mode === "dark" || (mode === "system" && media?.matches === true);
    document.documentElement.classList.toggle("dark-mode", dark);
    document.documentElement.classList.toggle("light-mode", !dark);
  }

  /** @param {ThemeMode} next */
  function publish(next) {
    const changed = mode !== next;
    mode = next;
    apply();
    if (changed) for (const listener of [...listeners]) listener();
  }

  window.__NMR_GUI_THEME__ = Object.freeze({
    read: () => mode,
    set: function (next) {
      publish(next);
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // The selected theme stays live when browser storage is unavailable.
      }
    },
    subscribe: function (listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    }
  });

  window.addEventListener("storage", function (event) {
    if (event.key !== storageKey && event.key !== null) return;
    try {
      if (event.storageArea !== window.localStorage) return;
    } catch {
      return;
    }
    publish(readStoredMode());
  });
  media?.addEventListener("change", function () {
    if (mode === "system") apply();
  });
  apply();
})();
