import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
import type { JobState } from "../../api/job-state";
import type { OperationRef } from "../../api/operation-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobDescriptionUpdateMatchesTarget,
  type JobDescriptionRecovery,
  type JobDescriptionUpdateState,
  type JobDescriptionUpdateTarget
} from "./job-description-update-state";
import { sameJobSelectionTarget } from "./job-request-scope";
import {
  selectedJobResourceKey,
  type SelectedJob,
  type SelectedJobDetailReadState,
  type SelectedJobState
} from "./selected-job-state";

export type SelectedJobDetailsPanelModelInput = Readonly<{
  selectedJob: SelectedJobState;
  detailRead: SelectedJobDetailReadState;
  descriptionUpdate: JobDescriptionUpdateState;
  descriptionTarget: JobDescriptionUpdateTarget | null;
  descriptionUpdateBlocked: boolean;
}>;

export type JobDescriptionRecoveryView =
  | Readonly<{
      kind: "unconfirmed";
      message: string;
      jobRef: JobRef;
      projectRef: ProjectRef;
      actorRef: PrincipalRef;
      apiOrigin: string;
    }>
  | Readonly<{
      kind: "not-tracked";
      message: string;
      jobRef: JobRef;
      projectRef: ProjectRef;
      actorRef: PrincipalRef;
      apiOrigin: string;
    }>;

/** Recovery instructions apply equally to the selected editor and a detached recovery card. */
export function jobDescriptionRecoveryMessage(kind: JobDescriptionRecoveryView["kind"]): string {
  return kind === "unconfirmed" ? "We don’t know whether the description was saved. Refresh Jobs before deciding whether to save again."
    : "Description recovery is paused. Resume it, refresh Jobs, and review the saved description before saving again.";
}

export type SelectedJobFactsView = Readonly<{
  jobRef: JobRef;
  state: JobState;
  createdAt: string;
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  submitterRef: PrincipalRef;
  operationRef: OperationRef;
  requestFingerprint: string;
  specificationFingerprint: string;
}>;

export type SelectedJobSpecificationView =
  | Readonly<{
      kind: "conflicted";
      message: string;
    }>
  | Readonly<{ kind: "loaded"; specification: string }>
  | Readonly<{ kind: "error"; message: string }>
  | Readonly<{ kind: "loading"; message: string }>;

export type SelectedJobDescriptionUpdateView =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "preparing" }>
  | Readonly<{ kind: "running" }>
  | Readonly<{ kind: "saved"; description: string }>
  | Readonly<{ kind: "observed"; attemptedDescription: string; message: string }>
  | Readonly<{
      kind: "input-invalid";
      attemptedDescription: string;
      message: string;
    }>
  | Readonly<{
      kind: "update-failed";
      attemptedDescription: string;
      message: string;
    }>
  | Readonly<{
      kind: "unconfirmed";
      description: string;
      message: string;
    }>
  | Readonly<{
      kind: "not-tracked";
      description: string;
      message: string;
    }>;

export type SelectedJobDetailsView = Readonly<{
  resourceKey: ReturnType<typeof selectedJobResourceKey>;
  retained: boolean;
  currentDescription: string;
  descriptionUpdateBlocked: boolean;
  descriptionUpdate: SelectedJobDescriptionUpdateView;
  specification: SelectedJobSpecificationView;
  facts: SelectedJobFactsView;
}>;

export type SelectedJobDetailsPanelModel = Readonly<{
  unrelatedRecovery: JobDescriptionRecoveryView | null;
  selected: SelectedJobDetailsView | null;
}>;

export function selectedJobDetailsPanelModel({
  selectedJob,
  detailRead,
  descriptionUpdate,
  descriptionTarget,
  descriptionUpdateBlocked
}: SelectedJobDetailsPanelModelInput): SelectedJobDetailsPanelModel {
  const recovery = descriptionRecovery(descriptionUpdate);
  const selectedRecovery = selectedJob !== undefined && recovery !== null &&
      jobDescriptionUpdateMatchesTarget(recovery, descriptionTarget)
    ? recovery
    : null;
  const selectedNonRecovery = selectedJob !== undefined && recovery === null &&
      descriptionUpdate.status !== "idle" &&
      descriptionUpdate.jobRef === selectedJob.target.selection
    ? descriptionUpdate
    : null;
  const selectedUpdate = selectedRecovery ?? selectedNonRecovery;

  return Object.freeze({
    unrelatedRecovery: recovery !== null && selectedRecovery === null
      ? recoveryView(recovery)
      : null,
    selected: selectedJob === undefined
      ? null
      : selectedView(
          selectedJob,
          detailRead,
          selectedUpdate,
          descriptionUpdateBlocked
        )
  });
}

function descriptionRecovery(
  update: JobDescriptionUpdateState
): JobDescriptionRecovery | null {
  return update.status === "unconfirmed" || update.status === "not-tracked"
    ? update
    : null;
}

function recoveryView(
  recovery: JobDescriptionRecovery
): JobDescriptionRecoveryView {
  const common = {
    message: recovery.message,
    jobRef: recovery.jobRef,
    projectRef: recovery.projectRef,
    actorRef: recovery.actorRef,
    apiOrigin: recovery.apiOrigin
  };
  return recovery.status === "unconfirmed"
    ? Object.freeze({ kind: "unconfirmed", ...common })
    : Object.freeze({ kind: "not-tracked", ...common });
}

function selectedView(
  selectedJob: SelectedJob,
  detailRead: SelectedJobDetailReadState,
  update: Exclude<JobDescriptionUpdateState, { status: "idle" }> | null,
  descriptionUpdateBlocked: boolean
): SelectedJobDetailsView {
  const snapshot = selectedJob.snapshot;
  return Object.freeze({
    resourceKey: selectedJobResourceKey(selectedJob),
    retained: selectedJob.observation === "retained",
    currentDescription: snapshot.description,
    descriptionUpdateBlocked,
    descriptionUpdate: descriptionUpdateView(update),
    specification: specificationView(selectedJob, detailRead),
    facts: Object.freeze({
      jobRef: snapshot.jobRef,
      state: snapshot.state,
      createdAt: snapshot.createdAt,
      projectRef: snapshot.projectRef,
      analysisKindRef: snapshot.analysisKindRef,
      submitterRef: snapshot.submitterRef,
      operationRef: snapshot.operationRef,
      requestFingerprint: snapshot.requestFingerprint,
      specificationFingerprint: snapshot.specificationFingerprint
    })
  });
}

function descriptionUpdateView(
  update: Exclude<JobDescriptionUpdateState, { status: "idle" }> | null
): SelectedJobDescriptionUpdateView {
  if (update === null) return Object.freeze({ kind: "none" });
  switch (update.status) {
    case "preparing":
      return Object.freeze({ kind: "preparing" });
    case "running":
      return Object.freeze({ kind: "running" });
    case "saved":
      return Object.freeze({ kind: "saved", description: update.description });
    case "observed":
      return Object.freeze({ kind: "observed", attemptedDescription: update.attemptedDescription, message: update.message });
    case "invalid":
      return Object.freeze({
        kind: update.failure.kind === "input-validation"
          ? "input-invalid"
          : "update-failed",
        attemptedDescription: update.attemptedDescription,
        message: update.message
      });
    case "unconfirmed":
      return Object.freeze({
        kind: "unconfirmed",
        description: update.description,
        message: update.message
      });
    case "not-tracked":
      return Object.freeze({
        kind: "not-tracked",
        description: update.description,
        message: update.message
      });
  }
}

function specificationView(
  selectedJob: SelectedJob,
  detailRead: SelectedJobDetailReadState
): SelectedJobSpecificationView {
  if (selectedJob.observation === "conflicted") {
    return Object.freeze({
      kind: "conflicted",
      message:
        "We received conflicting details for this Job and cannot show its analysis input. Refresh the Jobs list or select another Job."
    });
  }
  if (selectedJob.specification !== undefined) {
    return Object.freeze({
      kind: "loaded",
      specification: selectedJob.specification
    });
  }
  if (
    detailRead.status === "error" &&
    sameJobSelectionTarget(detailRead.target, selectedJob.target)
  ) {
    return Object.freeze({ kind: "error", message: detailRead.message });
  }
  return Object.freeze({ kind: "loading", message: "Loading analysis input." });
}
