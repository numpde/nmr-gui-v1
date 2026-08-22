import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";
import type { ProviderRef } from "../../api/provider-ref";
import { referenceDisplayLabel } from "./reference-display";
import {
  jobProviderSelectionComparison,
  jobProviderSelectionWorkflowScope,
  sameJobProviderSelectionResource,
  type JobProviderSelectionDraft,
  type JobProviderSelectionUnconfirmed,
  type JobProviderSelectionWorkflow
} from "./job-provider-selection-workflow";
import type { JobProviderSelectionState } from "./job-provider-selection-workflow";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";
import type { SelectedJobResourceSelection } from "./selected-job-state";

export type JobProviderSelectionPanelModelInput = Readonly<{
  state: JobProviderSelectionState;
  selection: SelectedJobResourceSelection;
  availableProviders: readonly AnalysisProviderListItem[];
  mutationAllowed: boolean;
  jobDescription?: string | undefined;
}>;

export type JobProviderSelectionContextView =
  | Readonly<{ kind: "identity-conflict"; jobRef: string; message: string }>
  | Readonly<{ kind: "no-job"; message: "No job selected." }>
  | Readonly<{ kind: "job"; jobRef: string; description?: string | undefined }>;

export type JobProviderSelectionReadActionView = Readonly<{
  state: "ready" | "disabled" | "busy";
}>;

export type ProviderSelectionDisplayItem = Readonly<{
  providerRef: ProviderRef;
  label: string;
}>;

export type ProviderSelectionCandidateView = Readonly<{
  providerRef: ProviderRef;
  label: string;
  selected: boolean;
  advertised: boolean;
  unadvertisedSelectionSuffix: string;
}>;

export type JobProviderSelectionEditorView =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{ kind: "edit"; disabled: boolean }>
  | Readonly<{
      kind: "draft";
      candidates: readonly ProviderSelectionCandidateView[];
      clearDisabled: boolean;
      reviewDisabled: boolean;
    }>
  | Readonly<{
      kind: "preview";
      confirmation: "replace-all" | "clear-all";
      intendedProviders: readonly ProviderSelectionDisplayItem[];
    }>
  | Readonly<{
      kind: "preparing";
      message: "Preparing provider selection update.";
      intendedProviders: readonly ProviderSelectionDisplayItem[];
    }>
  | Readonly<{
      kind: "running";
      message: "Updating provider selection.";
      intendedProviders: readonly ProviderSelectionDisplayItem[];
    }>
  | Readonly<{
      kind: "preparation-failed";
      message: string;
      intendedProviders: readonly ProviderSelectionDisplayItem[];
    }>
  | Readonly<{ kind: "rejected"; message: string; editDisabled: boolean }>
  | Readonly<{ kind: "observed"; message: string; editDisabled: boolean }>;

export type JobProviderSelectionUncertaintyView = Readonly<{
  kind: "current" | "retained";
  heading: "Update unconfirmed" | "Previous update unconfirmed";
  message: string;
  latestReadFailure: string | null;
  canReconcile: boolean;
  jobRef: string;
  intendedProviders: readonly ProviderSelectionDisplayItem[];
  retainedContext: Readonly<{
    apiOrigin: string;
    projectRef: string;
    principalRef: string;
  }> | null;
  instruction: string;
}>;

export type JobProviderSelectionPanelModel =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{
      kind: "visible";
      context: JobProviderSelectionContextView;
      mutationAllowed: boolean;
      lastRefreshedAt: string | null;
      readAction: JobProviderSelectionReadActionView;
      currentSelection: readonly ProviderSelectionDisplayItem[] | null;
      failureMessage: string | null;
      editor: JobProviderSelectionEditorView;
      uncertainty: JobProviderSelectionUncertaintyView | null;
    }>;

const freeze = <T extends object>(value: T): Readonly<T> => Object.freeze(value);

function providerLabel(
  providerRef: ProviderRef,
  provider: AnalysisProviderListItem | undefined
): string {
  return referenceDisplayLabel(providerRef, provider === undefined ? {} : {
    displayName: provider.displayName,
    description: provider.providerDescription
  });
}

function displayItems(
  refs: readonly ProviderRef[],
  providers: ReadonlyMap<ProviderRef, AnalysisProviderListItem>
): readonly ProviderSelectionDisplayItem[] {
  return freeze(refs.map((providerRef) => freeze({
    providerRef,
    label: providerLabel(providerRef, providers.get(providerRef))
  })));
}

function sameRefs(left: readonly ProviderRef[], right: readonly ProviderRef[]) {
  return left.length === right.length && left.every((ref, index) => ref === right[index]);
}

function currentWorkflow(
  state: JobProviderSelectionState,
  scope: JobRequestScope | undefined
): JobProviderSelectionWorkflow | undefined {
  const workflowScope = jobProviderSelectionWorkflowScope(state.workflow);
  return scope !== undefined && workflowScope !== undefined &&
      sameJobRequestScope(scope, workflowScope)
    ? state.workflow
    : undefined;
}

function candidateViews(
  workflow: JobProviderSelectionDraft,
  providers: ReadonlyMap<ProviderRef, AnalysisProviderListItem>
): readonly ProviderSelectionCandidateView[] {
  const refs = new Set<ProviderRef>([
    ...workflow.currentProviderRefs,
    ...workflow.draftProviderRefs,
    ...providers.keys()
  ]);
  return freeze([...refs].sort().map((providerRef) => {
    const advertised = providers.has(providerRef);
    const selected = workflow.draftProviderRefs.includes(providerRef);
    return freeze({
      providerRef,
      label: providerLabel(providerRef, providers.get(providerRef)),
      selected,
      advertised,
      unadvertisedSelectionSuffix: !advertised && selected
        ? " — selected; not currently advertised"
        : ""
    });
  }));
}

function uncertaintyView(
  value: JobProviderSelectionUnconfirmed,
  currentScope: JobRequestScope | undefined,
  providers: ReadonlyMap<ProviderRef, AnalysisProviderListItem>,
  retained: boolean
): JobProviderSelectionUncertaintyView {
  const selected = currentScope !== undefined &&
    sameJobProviderSelectionResource(value.scope, currentScope);
  return freeze({
    kind: retained ? "retained" : "current",
    heading: retained ? "Previous update unconfirmed" : "Update unconfirmed",
    message: value.outcome.message,
    latestReadFailure: value.lastReadFailure?.message ?? null,
    canReconcile: selected,
    jobRef: value.scope.jobRef,
    intendedProviders: displayItems(value.intendedProviderRefs, providers),
    retainedContext: retained ? freeze({
      apiOrigin: value.scope.apiOrigin,
      projectRef: value.scope.projectRef,
      principalRef: value.scope.principalRef
    }) : null,
    instruction: selected
      ? "Load the current provider selection before making another change."
      : "Restore this API origin, use a credential authorized for this Project, then select this Job and load its current provider selection. No retry is automatic."
  });
}

export function jobProviderSelectionPanelModel(
  input: JobProviderSelectionPanelModelInput
): JobProviderSelectionPanelModel {
  const { state, selection } = input;
  const providers = new Map(input.availableProviders.map((provider) => [
    provider.providerRef,
    provider
  ]));
  const currentScope = selection.currentJobScope;
  const workflow = currentWorkflow(state, currentScope);
  const recovery = state.recovery;
  const selectedJobRef = selection.identityConflictJobRef ?? currentScope?.jobRef;
  if (
    selectedJobRef === undefined &&
    state.workflow.status === "idle" &&
    recovery === null
  ) return freeze({ kind: "hidden" });

  const context: JobProviderSelectionContextView = selection.identityConflictJobRef !== undefined
    ? freeze({
        kind: "identity-conflict",
        jobRef: selection.identityConflictJobRef,
        message: `Provider selection is unavailable because identity details conflict for ${selection.identityConflictJobRef}.`
      })
    : currentScope === undefined
      ? freeze({ kind: "no-job", message: "No job selected." as const })
      : freeze({
          kind: "job",
          jobRef: currentScope.jobRef,
          ...(input.jobDescription === undefined ? {} : { description: input.jobDescription })
        });

  const providerRefs = workflow !== undefined && "currentProviderRefs" in workflow
    ? workflow.currentProviderRefs
    : undefined;
  const reading = workflow?.status === "reading";
  const readBlocked = workflow !== undefined && [
    "draft", "preview-replace", "preview-clear", "preparing",
    "preparation-failed", "running"
  ].includes(workflow.status);
  const readAction = freeze({
    state: currentScope === undefined || selection.identityConflictJobRef !== undefined
      ? "disabled"
      : reading
        ? "busy"
        : readBlocked
          ? "disabled"
          : "ready"
  } as JobProviderSelectionReadActionView);

  let editor: JobProviderSelectionEditorView = freeze({ kind: "hidden" });
  if (workflow !== undefined) {
    switch (workflow.status) {
      case "ready":
      case "committed":
        editor = freeze({
          kind: "edit",
          disabled: !input.mutationAllowed || recovery !== null
        });
        break;
      case "reading":
        editor = freeze({ kind: "edit", disabled: true });
        break;
      case "draft":
        editor = freeze({
          kind: "draft",
          candidates: candidateViews(workflow, providers),
          clearDisabled: workflow.draftProviderRefs.length === 0,
          reviewDisabled: sameRefs(workflow.currentProviderRefs, workflow.draftProviderRefs)
        });
        break;
      case "preview-replace":
      case "preview-clear":
        const confirmation: "replace-all" | "clear-all" =
          workflow.status === "preview-clear" ? "clear-all" : "replace-all";
        editor = freeze({
          kind: "preview",
          confirmation,
          intendedProviders: displayItems(workflow.intendedProviderRefs, providers)
        });
        break;
      case "preparing":
        editor = freeze({
          kind: "preparing",
          message: "Preparing provider selection update." as const,
          intendedProviders: displayItems(workflow.intendedProviderRefs, providers)
        });
        break;
      case "running":
        editor = freeze({
          kind: "running",
          message: "Updating provider selection." as const,
          intendedProviders: displayItems(workflow.intendedProviderRefs, providers)
        });
        break;
      case "preparation-failed":
        editor = freeze({
          kind: "preparation-failed",
          message: workflow.message,
          intendedProviders: displayItems(workflow.intendedProviderRefs, providers)
        });
        break;
      case "rejected":
        editor = freeze({
          kind: "rejected",
          message: `Provider selection was not changed (HTTP ${workflow.outcome.httpStatus}).`,
          editDisabled: !input.mutationAllowed || recovery !== null
        });
        break;
      case "observed":
        editor = freeze({
          kind: "observed",
          message: `Current selection ${jobProviderSelectionComparison(workflow) === "matches-intended" ? "matches the requested update" : "differs from the requested update"}.`,
          editDisabled: !input.mutationAllowed || recovery !== null
        });
        break;
      case "read-failed":
      case "unconfirmed":
      case "idle":
        break;
    }
  }

  const uncertainty = workflow?.status === "unconfirmed"
    ? uncertaintyView(workflow, currentScope, providers, false)
    : recovery === null
      ? null
      : uncertaintyView(recovery, currentScope, providers, true);
  return freeze({
    kind: "visible",
    context,
    mutationAllowed: input.mutationAllowed,
    lastRefreshedAt: workflow === undefined
      ? null
      : state.lastRefreshedAt ?? null,
    readAction,
    currentSelection: providerRefs === undefined ? null : displayItems(providerRefs, providers),
    failureMessage: workflow?.status === "read-failed" ? workflow.failure.message : null,
    editor,
    uncertainty
  });
}
