import { useEffect, useState } from "react";

import { THEME_KEY, type ThemeMode, parseThemeSetting, readThemeSetting, setTheme } from "../theme";

export default function ThemeToggle() {
  const [mode, setMode] = useState<ThemeMode>(() => {
    return readThemeSetting() ?? "system";
  });

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== THEME_KEY) {
        return;
      }

      setMode(parseThemeSetting(event.newValue) ?? "system");
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const onClick = () => {
    const nextMode = cycleThemeMode(mode);
    setMode(nextMode);
    setTheme(nextMode);
  };

  return (
    <button
      type="button"
      className="theme-toggle theme-toggle-button"
      aria-label={`Theme mode ${mode}. Activate ${cycleThemeMode(mode)}.`}
      onClick={onClick}
      title={`Theme: ${mode}`}
    >
      <span className="theme-toggle__label">{`Theme mode ${mode}`}</span>
      {themeIcon(mode)}
    </button>
  );
}

function cycleThemeMode(mode: ThemeMode): ThemeMode {
  if (mode === "system") {
    return "light";
  }

  if (mode === "light") {
    return "dark";
  }

  return "system";
}

function themeIcon(mode: ThemeMode): JSX.Element {
  if (mode === "dark") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 1 0 21 12.79z" />
      </svg>
    );
  }

  if (mode === "light") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <line x1="12" y1="2" x2="12" y2="4" />
        <line x1="12" y1="20" x2="12" y2="22" />
        <line x1="4.93" y1="4.93" x2="6.34" y2="6.34" />
        <line x1="17.66" y1="17.66" x2="19.07" y2="19.07" />
        <line x1="2" y1="12" x2="4" y2="12" />
        <line x1="20" y1="12" x2="22" y2="12" />
        <line x1="4.93" y1="19.07" x2="6.34" y2="17.66" />
        <line x1="17.66" y1="6.34" x2="19.07" y2="4.93" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="4" width="18" height="12" rx="2" ry="2" />
      <line x1="7" y1="21" x2="17" y2="21" />
      <path d="M12 16V4" />
      <path d="M9 8h6" />
      <path d="M9 12h6" />
      <path d="M9 16h6" />
    </svg>
  );
}
