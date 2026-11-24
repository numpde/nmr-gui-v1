import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import ThemeToggle from "./ThemeToggle";
import { FeatureErrorBoundary } from "./FeatureErrorBoundary";
import { DebugTools } from "./DebugTools";
import type { WelcomeEligibility } from "./WelcomeDialog";
import { useTrayOverlap } from "./use-tray-overlap";

import "./preference-controls.css";

const WelcomeDialog = lazy(() => import("./WelcomeDialog").then(({ WelcomeDialog }) => ({ default: WelcomeDialog })));

export function PreferenceControlDock({
  apiOrigin,
  welcome,
  children
}: Readonly<{ apiOrigin: string; welcome?: WelcomeEligibility | undefined; children: ReactNode }>) {
  const tray = useRef<HTMLDivElement>(null);
  const overlapping = useTrayOverlap(tray);
  const [manual, setManual] = useState<"unopened" | "open" | "closed">("unopened");
  return <div ref={tray} className="preference-control-dock" data-overlapping={overlapping}>
    <button type="button" className="preference-control" title="About" aria-label="About"
      aria-haspopup="dialog" onClick={() => setManual("open")}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7v.01" />
      </svg>
    </button>
    <a className="preference-control" href="/providers" target="_blank" rel="noopener noreferrer"
      title="Providers (opens in a new tab)" aria-label="Providers (opens in a new tab)">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="3" width="6" height="6" rx="1" />
        <rect x="15" y="3" width="6" height="6" rx="1" />
        <rect x="9" y="15" width="6" height="6" rx="1" />
        <path d="M6 9v3h12V9M12 12v3" />
      </svg>
    </a>
    {welcome !== undefined || manual !== "unopened" ? <FeatureErrorBoundary label="Welcome message" retry={false}
      failureMessage="You can continue using the workspace.">
      <Suspense fallback={null}>
        <WelcomeDialog apiOrigin={apiOrigin} eligibility={welcome} manualOpen={manual === "open"} onClose={() => setManual("closed")} />
      </Suspense>
    </FeatureErrorBoundary> : null}
    <ThemeToggle />
    <DebugTools />
    {children}
  </div>;
}
