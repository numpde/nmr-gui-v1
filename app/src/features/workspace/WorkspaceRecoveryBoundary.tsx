import type { ReactNode } from "react";

import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";

/** Owns last-resort recovery semantics for the workspace state owner. */
export function WorkspaceRecoveryBoundary({
  children,
  label
}: Readonly<{ children: ReactNode; label: string }>) {
  return (
    <FeatureErrorBoundary
      failureMessage="Workspace state and unfinished recovery information were cleared. An API request may still have taken effect. Check the current API state before repeating an action."
      label={label}
      retryLabel="Restart workspace"
    >
      {children}
    </FeatureErrorBoundary>
  );
}
