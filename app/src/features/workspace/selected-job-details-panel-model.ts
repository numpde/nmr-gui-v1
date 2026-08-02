import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
import type { OperationRef } from "../../api/operation-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobDescriptionUpdateMatchesTarget,
  type JobDescriptionRecovery,
  type JobDescriptionUpdateState,
  type JobDescriptionUpdateTarget
} from "./job-description-update-controller";
import type {
  SelectedJobDetailReadState
} from "./job-directory-controller";
import { sameJobSelectionTarget } from "./job-request-scope";
import type { SelectedJob, SelectedJobState } from "./selected-job-state";
import { stateSentence } from "./state-display";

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

export type SelectedJobFactsView = Readonly<{
  jobRef: JobRef;
  state: string;
  createdAt: string;
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  actorRef: PrincipalRef;
  operationRef: OperationRef;
  requestFingerprint: string;
  specificationFingerprint: string;
}>;

export type SelectedJobDetailsResourceKey = string & Readonly<{
  __selectedJobDetailsResourceKey: never;
}>;

export type SelectedJobSpecificationView =
  | Readonly<{
      kind: "conflicted";
      message: "Analysis input is unavailable because this Job was returned with conflicting identity details.";
    }>
  | Readonly<{ kind: "loaded"; specification: string }>
  | Readonly<{ kind: "error"; message: string }>
  | Readonly<{ kind: "loading"; message: "Loading analysis input." }>;

export type SelectedJobDescriptionUpdateView =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "preparing" }>
  | Readonly<{ kind: "running" }>
  | Readonly<{ kind: "saved"; description: string }>
  | Readonly<{ kind: "observed"; message: string }>
  | Readonly<{
      kind: "invalid";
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
  resourceKey: SelectedJobDetailsResourceKey;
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
      state: stateSentence(snapshot.state),
      createdAt: snapshot.createdAt,
      projectRef: snapshot.projectRef,
      analysisKindRef: snapshot.analysisKindRef,
      actorRef: snapshot.actorRef,
      operationRef: snapshot.operationRef,
      requestFingerprint: snapshot.requestFingerprint,
      specificationFingerprint: snapshot.specificationFingerprint
    })
  });
}

function selectedJobResourceKey(
  selectedJob: SelectedJob
): SelectedJobDetailsResourceKey {
  const { scope, selection } = selectedJob.target;
  return JSON.stringify([
    scope.apiOrigin,
    scope.credentialRevision,
    scope.principalRef,
    scope.projectRef,
    selection
  ]) as SelectedJobDetailsResourceKey;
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
      return Object.freeze({ kind: "observed", message: update.message });
    case "invalid":
      return Object.freeze({
        kind: "invalid",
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
        "Analysis input is unavailable because this Job was returned with conflicting identity details."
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
