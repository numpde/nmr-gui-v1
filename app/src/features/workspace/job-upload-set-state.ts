/** Separates complete observed membership, local edits, an in-flight replacement and recovery tied to the original Job authority. */
import type { UploadMetadata, UploadRef } from "../../api/upload-metadata";
import type { JobUploadSet } from "../../api/job-upload-set";
import { sameJobRequestScope, type JobRequestScope } from "./job-request-scope";
import { uploadDirectoryItemsForScope, type UploadDirectoryState } from "./upload-directory-state";

export type JobUploadSetReady = Readonly<{
  status: "ready";
  scope: JobRequestScope;
  uploadRefs: JobUploadSet;
}>;
export type JobUploadSetEdit = Readonly<{
  status: "editing";
  scope: JobRequestScope;
  uploadRefs: JobUploadSet;
  observedUploadRefs?: JobUploadSet;
  // Retain new selections when a directory refresh removes their metadata from loaded pages.
  additions: readonly UploadMetadata[];
  removals: readonly UploadRef[];
}>;

export function jobUploadSetIntendedRefs(edit: JobUploadSetEdit): JobUploadSet {
  return [...edit.uploadRefs.filter((ref) => !edit.removals.includes(ref)),
    ...edit.additions.map((upload) => upload.uploadRef)].sort();
}

/** Uses current scoped metadata for staged additions, retaining their captured metadata when no directory entry is available. */
export function jobUploadSetAdditionMetadata(edit: JobUploadSetEdit, directory: UploadDirectoryState): readonly UploadMetadata[] {
  const current = new Map(uploadDirectoryItemsForScope(directory, edit.scope).map((upload) => [upload.uploadRef, upload]));
  return edit.additions.map((added) => current.get(added.uploadRef) ?? added);
}

export type JobUploadSetReplacement = Readonly<{
  status: "preparing" | "updating";
  scope: JobRequestScope;
  intended: JobUploadSet;
  observedUploadRefs?: JobUploadSet;
  // Retain baseline members in the card inventory while their replacement is pending.
  uploadRefs: JobUploadSet;
  // Keep newly selected Uploads visible if their directory page changes during Save.
  additions: readonly UploadMetadata[];
}>;
export type JobUploadSetRecovery = Readonly<{
  attempt: JobUploadSetReplacement;
  uncertainties: readonly Readonly<{ message: string; intended: JobUploadSet }>[];
  latestAttemptOutcome: "known" | "unconfirmed";
  observed?: JobUploadSet;
  scope: JobRequestScope;
  message: string;
  /** Confirmed deletions constrain restored drafts without rewriting historical request/read evidence. */
  deletedUploadRefs?: readonly UploadRef[];
}>;
export type JobUploadSetView =
  | Readonly<{ status: "idle" }>
  | Readonly<{ status: "reading"; scope: JobRequestScope; uploadRefs?: JobUploadSet }>
  | Readonly<{
      status: "error";
      scope: JobRequestScope;
      message: string;
      messagePlacement: "inline" | "recovery";
      uploadRefs?: JobUploadSet;
    }>
  | JobUploadSetReady
  | JobUploadSetEdit
  | JobUploadSetReplacement;
export type JobUploadSetState = Readonly<{
  view: JobUploadSetView;
  recovery: JobUploadSetRecovery | null;
}>;

export function jobUploadSetForScope(
  state: JobUploadSetState,
  scope: JobRequestScope | undefined
): JobUploadSetReady | undefined {
  return state.view.status === "ready" && scope !== undefined &&
    sameJobRequestScope(state.view.scope, scope)
    ? state.view : undefined;
}

/** A reimported credential may reconcile the original Job; revision equality remains required for active-request settlement. */
export function sameJobUploadRecoveryAuthority(
  left: JobRequestScope,
  right: JobRequestScope
): boolean {
  return left.apiOrigin === right.apiOrigin &&
    left.principalRef === right.principalRef &&
    left.projectRef === right.projectRef && left.jobRef === right.jobRef;
}

export function jobUploadSetIsChanging(state: JobUploadSetState): boolean {
  return state.view.status === "preparing" || state.view.status === "updating";
}

/** Projects observed membership during an update without presenting intended membership as committed. */
export function jobUploadSetObservedRefs(
  state: JobUploadSetState,
  scope: JobRequestScope | undefined
): JobUploadSet | undefined {
  return "uploadRefs" in state.view && scope !== undefined &&
    sameJobRequestScope(state.view.scope, scope)
    ? ("observedUploadRefs" in state.view ? state.view.observedUploadRefs : undefined) ?? state.view.uploadRefs : undefined;
}

/** Shows the local selection during editing and saving; busy controls distinguish intent from a confirmed result. */
export function jobUploadSetDisplayedRefs(
  state: JobUploadSetState,
  scope: JobRequestScope | undefined
): JobUploadSet | undefined {
  if (state.view.status === "idle" || scope === undefined || !sameJobRequestScope(state.view.scope, scope)) return undefined;
  if (state.view.status === "editing") return jobUploadSetIntendedRefs(state.view);
  if (state.view.status === "preparing" || state.view.status === "updating") return state.view.intended;
  return "uploadRefs" in state.view ? state.view.uploadRefs : undefined;
}

/** Supplies display metadata during the scoped edit or pending save, never committed membership; other states return no additions. */
export function jobUploadSetAddedUploads(
  state: JobUploadSetState,
  scope: JobRequestScope | undefined
): readonly UploadMetadata[] {
  return "additions" in state.view && scope !== undefined &&
    sameJobRequestScope(state.view.scope, scope)
    ? state.view.additions : [];
}

/** A read reconciles current membership, never the historical effect of a lost PUT. */
export function jobUploadSetNeedsReconciliation(state: JobUploadSetState): boolean {
  return state.recovery !== null && (state.recovery.observed === undefined ||
    state.view.status === "idle" || !sameJobUploadRecoveryAuthority(state.recovery.scope, state.view.scope));
}

export function jobUploadSetEditChanged(edit: JobUploadSetEdit): boolean {
  const current = edit.observedUploadRefs ?? edit.uploadRefs;
  const intended = jobUploadSetIntendedRefs(edit);
  return current.length !== intended.length || current.some((ref) => !intended.includes(ref));
}
