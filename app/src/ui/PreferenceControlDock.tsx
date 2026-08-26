import type { ReactNode } from "react";

import "./preference-controls.css";

export function PreferenceControlDock({
  children
}: Readonly<{ children: ReactNode }>) {
  return <div className="preference-control-dock">{children}</div>;
}
