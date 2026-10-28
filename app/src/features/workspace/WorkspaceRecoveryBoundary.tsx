import type { ReactNode } from "react";

import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";

/**
 * @displayWhen The workspace error boundary resets its failed client subtree.
 * @evidence Client state reset clears local recovery but cannot cancel or undo an API request already handed off.
 */
const WORKSPACE_RESET_MESSAGE = "The workspace’s local recovery information was cleared. Requests already sent may still have taken effect. Restart the workspace, then check what was saved before repeating an action.";

/** Owns last-resort recovery semantics for the workspace state owner. */
export function WorkspaceRecoveryBoundary({
  children,
  label
}: Readonly<{ children: ReactNode; label: string }>) {
  return (
    <FeatureErrorBoundary
      failureMessage={WORKSPACE_RESET_MESSAGE}
      label={label}
      retryLabel="Restart workspace"
    >
      {children}
    </FeatureErrorBoundary>
  );
}
