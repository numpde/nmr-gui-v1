import type { ReactNode } from "react";
import ThemeToggle from "./ThemeToggle";

import "./preference-controls.css";

export function PreferenceControlDock({
  children
}: Readonly<{ children: ReactNode }>) {
  return <div className="preference-control-dock"><ThemeToggle />{children}</div>;
}
