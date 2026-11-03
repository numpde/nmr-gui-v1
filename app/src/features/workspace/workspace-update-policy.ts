/** Chooses cross-view consequences of accepted actions. Controllers retain mutation
 * acceptance and membership ownership; navigation and read reconciliation are not actions. */
import type { JobSelectionTarget } from "./job-request-scope";
import type { RefreshableResource } from "./refreshable-resource";
import type { UploadMetadata } from "../../api/upload-metadata";
import type { SelectedUploadTarget } from "./selected-upload-state";
import type { JobSnapshot } from "../../api/job-snapshot";
import type { JobReadSuccess } from "../../api/job-read";
import type { JobRequestScope } from "./job-request-scope";
import type { JobCreateCommittedWorkflow } from "./job-create-workflow";
import type { JobDirectoryConsequenceExecutor, CommittedJobSelectionOutcome } from "./job-directory-consequence-executor";
import type { JobCancellationConsequence } from "./coordinators/job-cancellation-coordinator";
import { jobDeletionProjectScope, type JobDeletionState } from "./job-deletion-state";
import type { UploadDeletionTarget } from "./upload-deletion-state";
import { sameUploadTarget, type SelectedUploadState } from "./selected-upload-state";
import type { ProjectSelectionTarget } from "./project-discovery-state";
import { uploadOutcomeMessage } from "./operation-outcome-presentation";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";

export type JobUpdateEvent = Readonly<{
  kind: "job-submitted" | "job-providers-changed" | "attempts-changed";
  target: JobSelectionTarget;
}>;
type UploadDescriptionSavedEvent = Readonly<{
  kind: "upload-description-saved";
  target: SelectedUploadTarget;
  upload: UploadMetadata;
}>;
type JobSnapshotEvent = Readonly<{ kind: "job-description-saved"; scope: JobRequestScope; snapshot: JobSnapshot }>;
type JobStateEvent = Readonly<{ kind: "job-state-committed"; scope: JobRequestScope; snapshot: JobSnapshot; target: JobSelectionTarget }>;
type JobCreatedEvent = Readonly<{ kind: "job-created"; committed: JobCreateCommittedWorkflow }>;
type JobCancelledEvent = Readonly<{ kind: "job-cancelled"; consequence: JobCancellationConsequence }>;
type JobDeletedEvent = Readonly<{ kind: "job-deleted"; committed: Extract<JobDeletionState, { status: "committed" }> }>;
type UploadMutationEvent = Readonly<{ kind: "upload-reserved" | "upload-finalized"; scope: ProjectRequestScope }>;
type UploadDeletedEvent = Readonly<{ kind: "upload-deleted"; target: UploadDeletionTarget; projectSelection: ProjectSelectionTarget | undefined }>;
export type CreatedJobObservation = Readonly<{
  kind: "created-job-observed"; committed: JobCreateCommittedWorkflow; response: JobReadSuccess;
  scope: ProjectRequestScope; expectedSelection: JobSelectionTarget | undefined;
}>;
export type WorkspaceUpdateEvent = JobUpdateEvent | UploadDescriptionSavedEvent | JobSnapshotEvent |
  JobStateEvent | JobCreatedEvent | JobCancelledEvent | JobDeletedEvent | UploadMutationEvent | UploadDeletedEvent;

export type WorkspaceUpdatePorts = Readonly<{
  readSelectedJobTarget: () => JobSelectionTarget | undefined;
  resources: Readonly<Record<"attempts" | "results", Pick<RefreshableResource, "startWatch">>>;
  readProjectScope: () => ProjectRequestScope | undefined;
  reconcileUploadDirectory: (target: SelectedUploadTarget, upload: UploadMetadata) => void;
  acceptUploadMetadata: (target: SelectedUploadTarget, upload: UploadMetadata) => void;
  jobDirectory: Pick<JobDirectoryConsequenceExecutor,
    "applyVerifiedJobSnapshot" | "applyCommittedJobSelection" | "applyCancellationConsequence" | "applyCommittedDeletion">;
  createdJobs: Readonly<{ automaticallyRead: boolean; read: (committed: JobCreateCommittedWorkflow) => boolean }>;
  refreshUploadsAfterMutation: (scope: ProjectRequestScope) => void;
  refreshUploadsAfterDeletion: (target: SelectedUploadTarget) => void;
  readProjectSelection: () => ProjectSelectionTarget | undefined;
  readSelectedUpload: () => SelectedUploadState;
  deleteSelectedUpload: (target: SelectedUploadTarget) => void;
  reconcileDeletedUploadMembership: (target: SelectedUploadTarget) => void;
  captureUploadReadCancellation: () => () => void;
  reportOutcome: (message: string, tone: "success" | "error") => void;
}>;

/** A late action may not transfer its watch to a replacement selection. */
function watchJobResource(resource: "attempts" | "results", event: Readonly<{ target: JobSelectionTarget }>, ports: WorkspaceUpdatePorts): void {
  if (!projectIsCurrent(event.target.scope, ports) || ports.readSelectedJobTarget() !== event.target) return;
  ports.resources[resource].startWatch();
}
function watchAttempts(event: Readonly<{ target: JobSelectionTarget }>, ports: WorkspaceUpdatePorts): void {
  watchJobResource("attempts", event, ports);
}
function watchResults(event: Readonly<{ target: JobSelectionTarget }>, ports: WorkspaceUpdatePorts): void {
  watchJobResource("results", event, ports);
}
/** Reconcile confirmed metadata independently; one failed view must not prevent the other from updating. */
function acceptUploadDescription(event: UploadDescriptionSavedEvent, ports: WorkspaceUpdatePorts): void {
  const scope = ports.readProjectScope();
  if (scope === undefined || !sameProjectRequestScope(event.target.scope, scope)) return;
  const failures: unknown[] = [];
  try { ports.reconcileUploadDirectory(event.target, event.upload); }
  catch (cause) { failures.push(cause); }
  const current = ports.readProjectScope();
  if (current !== undefined && sameProjectRequestScope(event.target.scope, current)) {
    try { ports.acceptUploadMetadata(event.target, event.upload); }
    catch (cause) { failures.push(cause); }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Could not update both Upload views after the description was saved.");
}

/** A response for another Project cannot update the currently observable owners. */
function projectIsCurrent(scope: ProjectRequestScope, ports: WorkspaceUpdatePorts): boolean {
  const current = ports.readProjectScope();
  return current !== undefined && sameProjectRequestScope(scope, current);
}

/** Reconcile authoritative snapshots without inventing another read or changing selection. */
function acceptJobSnapshot(event: JobSnapshotEvent | JobStateEvent, ports: WorkspaceUpdatePorts): void {
  if (projectIsCurrent(event.scope, ports)) ports.jobDirectory.applyVerifiedJobSnapshot(event.scope, event.snapshot);
}

/** Reconcile the authoritative response first; only confirmed open state starts an Attempt watch. */
function acceptJobState(event: JobStateEvent, ports: WorkspaceUpdatePorts): void {
  acceptJobSnapshot(event, ports);
  if (event.snapshot.state === "open") watchAttempts(event, ports);
}

/** Presentation configuration decides whether a creation receipt is read automatically. */
function acceptJobCreated(event: JobCreatedEvent, ports: WorkspaceUpdatePorts): void {
  if (ports.createdJobs.automaticallyRead) ports.createdJobs.read(event.committed);
}

/** Preserve the exact selection receipt; its watch starts only after read-success publication. */
function acceptCreatedJobObservation(event: CreatedJobObservation, ports: WorkspaceUpdatePorts): CommittedJobSelectionOutcome {
  if (!projectIsCurrent(event.scope, ports)) return "unavailable-or-conflicted";
  return ports.jobDirectory.applyCommittedJobSelection(event.committed, event.response, event.scope, event.expectedSelection);
}

/** Cancellation can reconcile a snapshot; an unconfirmed outcome carries no replacement facts. */
function acceptJobCancellation(event: JobCancelledEvent, ports: WorkspaceUpdatePorts): void {
  if (event.consequence.kind === "merge-job-snapshot" && projectIsCurrent(event.consequence.scope, ports)) {
    ports.jobDirectory.applyCancellationConsequence(event.consequence);
  }
}

/** Removal and stale-list invalidation remain one transaction in the Job owner. */
function acceptJobDeletion(event: JobDeletedEvent, ports: WorkspaceUpdatePorts): void {
  if (projectIsCurrent(jobDeletionProjectScope(event.committed), ports)) ports.jobDirectory.applyCommittedDeletion(event.committed);
}

/** Reservation/finalization receipts lack directory metadata and pagination, so read once. */
function observeUploadMutation(event: UploadMutationEvent, ports: WorkspaceUpdatePorts): void {
  if (projectIsCurrent(event.scope, ports)) ports.refreshUploadsAfterMutation(event.scope);
}

/** Apply independent deletion effects despite callback failure, without downgrading API certainty. */
function acceptUploadDeletion(event: UploadDeletedEvent, ports: WorkspaceUpdatePorts): void {
  const { target, projectSelection } = event;
  const projectStillSelected = () => projectIsCurrent(target.scope, ports) && ports.readProjectSelection() === projectSelection;
  const failures: unknown[] = [];
  let refreshFailed = false;
  try {
    if (projectStillSelected()) ports.refreshUploadsAfterDeletion({ scope: target.scope, uploadRef: target.upload.uploadRef });
  } catch (cause) { refreshFailed = true; failures.push(cause); }
  try {
    if (projectStillSelected()) ports.reconcileDeletedUploadMembership({ scope: target.scope, uploadRef: target.upload.uploadRef });
  } catch (cause) { failures.push(cause); }
  try {
    const selected = ports.readSelectedUpload();
    if (projectStillSelected() && selected.status !== "idle" && sameUploadTarget(selected.target, { scope: target.scope, uploadRef: target.upload.uploadRef })) {
      // A reselected copy of the deleted resource is still gone; a newer read must survive cancellation.
      const cancelRead = ports.captureUploadReadCancellation();
      try { ports.deleteSelectedUpload({ scope: target.scope, uploadRef: target.upload.uploadRef }); }
      finally { cancelRead(); }
    }
  } catch (cause) { failures.push(cause); }
  // Only this consequence knows whether a confirmed deletion's directory refresh failed.
  try {
    ports.reportOutcome(uploadOutcomeMessage(target.upload.uploadRef, refreshFailed
      ? "Upload deleted, but the Uploads list could not refresh." : "Deleted."), refreshFailed ? "error" : "success");
  } catch (cause) { failures.push(cause); }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Could not complete all Upload deletion view updates.");
}

/** This declaration alone chooses cross-view effects; Results and other read publications have no reverse edge. */
export const WORKSPACE_UPDATE_RULES = Object.freeze({
  "job-created": acceptJobCreated,
  "created-job-observed": acceptCreatedJobObservation,
  "job-submitted": watchAttempts,
  "job-description-saved": acceptJobSnapshot,
  "job-state-committed": acceptJobState,
  "job-cancelled": acceptJobCancellation,
  "job-deleted": acceptJobDeletion,
  "job-providers-changed": watchAttempts,
  "attempts-changed": watchResults,
  "upload-reserved": observeUploadMutation,
  "upload-finalized": observeUploadMutation,
  "upload-deleted": acceptUploadDeletion,
  "upload-description-saved": acceptUploadDescription
} satisfies {
  [Kind in WorkspaceUpdateEvent["kind"]]: (event: WorkspaceUpdateEvent & { kind: Kind }, ports: WorkspaceUpdatePorts) => void
} & { "created-job-observed": typeof acceptCreatedJobObservation });

/** Dispatch an accepted action, preserving its captured scope and the effects' failure semantics. */
export function applyWorkspaceUpdateEvent(event: WorkspaceUpdateEvent, ports: WorkspaceUpdatePorts): void {
  // Narrow payload families for TypeScript; the declaration, rather than these branches, chooses effects.
  switch (event.kind) {
    case "job-created": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    case "job-description-saved": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    case "job-state-committed": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    case "job-cancelled": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    case "job-deleted": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    case "upload-reserved": case "upload-finalized": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    case "upload-deleted": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    case "upload-description-saved": return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
    default: return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
  }
}

/** Selection is the sole returning consequence: callers need the exact applied target before publishing success. */
export function applyCreatedJobObservation(event: CreatedJobObservation, ports: WorkspaceUpdatePorts): CommittedJobSelectionOutcome {
  return WORKSPACE_UPDATE_RULES[event.kind](event, ports);
}
