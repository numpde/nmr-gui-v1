import type { AdmittedSigningCredential } from "./credential-session-controller";
import type {
  JobCreateEditingWorkflow,
  JobCreateWorkflow
} from "./job-create-workflow";
import type { ProjectRequestScope } from "./project-request-scope";

export type JobCreateStartBlockReason =
  | "credential-import"
  | "credential-required"
  | "project-loading"
  | "project-required"
  | "analysis-kind-required"
  | "workflow-unavailable";

export type JobCreateStartAdmission =
  | Readonly<{
      status: "ready";
      credential: AdmittedSigningCredential;
      scope: ProjectRequestScope;
      workflow: JobCreateEditingWorkflow;
    }>
  | Readonly<{
      status: "blocked";
      reason: JobCreateStartBlockReason;
    }>;

/** Decide whether the exact current draft may begin Job-create preparation. */
export function jobCreateStartAdmission({
  workflow,
  currentWorkflow,
  credential,
  credentialImportRunning,
  apiOrigin,
  projectLoading,
  scope,
  analysisKindSelectionAdmitted,
  credentialIsUsable
}: Readonly<{
  workflow: JobCreateWorkflow;
  currentWorkflow: JobCreateWorkflow;
  credential: AdmittedSigningCredential | null;
  credentialImportRunning: boolean;
  apiOrigin: string;
  projectLoading: boolean;
  scope: ProjectRequestScope | undefined;
  analysisKindSelectionAdmitted: boolean;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>): JobCreateStartAdmission {
  if (workflow !== currentWorkflow || workflow.tag !== "editing") {
    return Object.freeze({ status: "blocked", reason: "workflow-unavailable" });
  }
  if (credentialImportRunning) {
    return Object.freeze({ status: "blocked", reason: "credential-import" });
  }
  if (credential === null || !credentialIsUsable(credential, apiOrigin)) {
    return Object.freeze({ status: "blocked", reason: "credential-required" });
  }
  if (projectLoading) {
    return Object.freeze({ status: "blocked", reason: "project-loading" });
  }
  if (scope === undefined) {
    return Object.freeze({ status: "blocked", reason: "project-required" });
  }
  if (!analysisKindSelectionAdmitted) {
    return Object.freeze({ status: "blocked", reason: "analysis-kind-required" });
  }
  return Object.freeze({ status: "ready", credential, scope, workflow });
}
