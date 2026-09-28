import type { ReactNode } from "react";
import ThemeToggle from "./ThemeToggle";

import "./preference-controls.css";

export function PreferenceControlDock({
  children
}: Readonly<{ children: ReactNode }>) {
  return <div className="preference-control-dock">
    <ThemeToggle />
    {children}
    <a className="preference-control" href="/about.html" target="_blank"
      rel="noopener noreferrer" title="About" aria-label="About (opens in a new tab)">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7v.01" />
      </svg>
    </a>
  </div>;
}
