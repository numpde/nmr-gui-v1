import { useEffect } from "react";

import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type { ProjectRef } from "../../api/project-ref";
import type { JobCancellationCoordinator } from "./coordinators/job-cancellation-coordinator";
import type { JobCancellationState } from "./job-cancellation-controller";
import type { JobListState } from "./job-list-state";

export type CommittedJobCancellationReconciliationTriggers = Readonly<{
  apiOrigin: string;
  credential: ImportedSigningCredential | null;
  credentialRevision: number;
  jobCancellation: JobCancellationState;
  jobList: JobListState;
  projectRef: ProjectRef | null;
}>;

/** Schedule cancellation reconciliation from committed workspace state. */
export function useJobCancellationReconciliation(
  coordinator: Pick<JobCancellationCoordinator, "reconcileStopped">,
  {
    apiOrigin,
    credential,
    credentialRevision,
    jobCancellation,
    jobList,
    projectRef
  }: CommittedJobCancellationReconciliationTriggers
): void {
  // Coordinator identity is composition wiring. The committed facts below
  // schedule its live authority reads without turning each render into work.
  useEffect(() => {
    coordinator.reconcileStopped();
  }, [
    apiOrigin,
    credential,
    credentialRevision,
    jobCancellation,
    jobList,
    projectRef
  ]);
}
