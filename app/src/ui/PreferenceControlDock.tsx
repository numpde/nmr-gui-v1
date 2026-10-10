import { useRef, type ReactNode } from "react";
import ThemeToggle from "./ThemeToggle";
import { AboutControl } from "./AboutControl";
import { useTrayOverlap } from "./use-tray-overlap";

import "./preference-controls.css";

export function PreferenceControlDock({
  apiOrigin,
  children
}: Readonly<{ apiOrigin: string; children: ReactNode }>) {
  const tray = useRef<HTMLDivElement>(null);
  const overlapping = useTrayOverlap(tray);
  return <div ref={tray} className="preference-control-dock" data-overlapping={overlapping}>
    <AboutControl apiOrigin={apiOrigin} />
    <ThemeToggle />
    {children}
  </div>;
}
