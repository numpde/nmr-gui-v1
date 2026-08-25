import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";
import type { ProviderRef } from "../../api/provider-ref";
import type {
  JobProviderSelectionPanelModel,
  ProviderSelectionDisplayItem,
  ProviderSelectionCandidateView
} from "./job-provider-selection-panel-model";
import type { JobProviderSelectionDirectory } from "./job-panel-bindings";

export type ColumnProviderCard = Readonly<{
  providerRef: ProviderRef;
  provider?: AnalysisProviderListItem;
  label: string;
  selected: boolean | null;
  editable: boolean;
  editDisabled: boolean;
  unadvertised: boolean;
}>;

export type ColumnJobProviderSelection = Readonly<{
  visible: boolean;
  cards: readonly ColumnProviderCard[];
  state:
    | Readonly<{ kind: "unknown"; message: string; loading: boolean }>
    | Readonly<{ kind: "ready"; selectedCount: number; editDisabled: boolean; message: string | null }>
    | Readonly<{ kind: "editing"; selectedCount: number; addedCount: number; removedCount: number; saveDisabled: boolean; message: string | null }>
    | Readonly<{ kind: "saving"; selectedCount: number; message: string }>
    | Readonly<{ kind: "unconfirmed"; message: string; canLoad: boolean }>;
}>;

export function columnJobProviderSelection(
  model: JobProviderSelectionPanelModel,
  providerDirectory: JobProviderSelectionDirectory,
  beginEditAllowed: boolean
): ColumnJobProviderSelection {
  if (model.kind === "hidden" || model.context.kind !== "job") {
    return {
      visible: false,
      cards: directoryCards(providerDirectory.providers),
      state: { kind: "unknown", message: "Provider selection unknown.", loading: false }
    };
  }

  const current = model.currentSelection;
  const currentRefs = refs(current ?? []);
  const editor = model.editor;
  const directoryApplicable = providerDirectory.kind !== "other-analysis";
  const directoryComplete = providerDirectory.kind === "complete";
  const availableProviders = directoryApplicable
    ? providerDirectory.providers
    : [];
  let intended: readonly ProviderSelectionDisplayItem[] | null = current;
  if (editor.kind === "draft") {
    intended = editor.candidates.filter((candidate) => candidate.selected);
  } else if (
    editor.kind === "preview" || editor.kind === "preparing" ||
    editor.kind === "running" || editor.kind === "preparation-failed"
  ) {
    intended = editor.intendedProviders;
  } else if (model.uncertainty?.kind === "current") {
    intended = model.uncertainty.intendedProviders;
  }

  const cards = !directoryApplicable
    ? directoryCards(providerDirectory.providers)
    : editor.kind === "draft"
      ? draftCards(
          availableProviders,
          editor.candidates,
          directoryComplete,
          model.mutationAllowed
        )
      : selectionCards(availableProviders, intended, directoryComplete);
  if (model.uncertainty !== null) {
    return {
      visible: true,
      cards,
      state: {
        kind: "unconfirmed",
        message: uncertaintyMessage(model.uncertainty),
        canLoad: model.uncertainty.canReconcile
      }
    };
  }
  if (editor.kind === "preparing" || editor.kind === "running") {
    return {
      visible: true,
      cards,
      state: {
        kind: "saving",
        selectedCount: intended?.length ?? 0,
        message: editor.message
      }
    };
  }
  if (
    editor.kind === "draft" || editor.kind === "preview" ||
    editor.kind === "preparation-failed"
  ) {
    const intendedRefs = refs(intended ?? []);
    return {
      visible: true,
      cards,
      state: {
        kind: "editing",
        selectedCount: intendedRefs.size,
        addedCount: differenceSize(intendedRefs, currentRefs),
        removedCount: differenceSize(currentRefs, intendedRefs),
        saveDisabled: !directoryComplete || !model.mutationAllowed ||
          (editor.kind === "draft" &&
            differenceSize(intendedRefs, currentRefs) === 0 &&
            differenceSize(currentRefs, intendedRefs) === 0),
        message: editor.kind === "preparation-failed" ? editor.message : null
      }
    };
  }
  if (model.readAction.state === "busy" || model.failureMessage !== null) {
    return {
      visible: true,
      cards,
      state: {
        kind: "unknown",
        message: model.failureMessage ?? "Loading provider selection.",
        loading: model.readAction.state === "busy"
      }
    };
  }
  if (current === null) {
    return {
      visible: true,
      cards,
      state: {
        kind: "unknown",
        message: model.failureMessage ?? "Provider selection unknown.",
        loading: false
      }
    };
  }
  const editDisabled = editor.kind === "edit"
    ? editor.disabled
    : editor.kind === "rejected" || editor.kind === "observed"
      ? editor.editDisabled
      : true;
  return {
    visible: true,
    cards,
    state: {
      kind: "ready",
      selectedCount: current.length,
      editDisabled: editDisabled || !beginEditAllowed ||
        (providerDirectory.kind === "other-analysis"
          ? !providerDirectory.jobAnalysisSelectable
          : !directoryComplete),
      message: editor.kind === "rejected"
        ? `Provider selection wasn’t changed: ${editor.summary}`
        : editor.kind === "observed" ? editor.message : null
    }
  };
}

function uncertaintyMessage(
  uncertainty: NonNullable<Extract<
    JobProviderSelectionPanelModel,
    { kind: "visible" }
  >["uncertainty"]>
): string {
  if (uncertainty.latestReadFailure !== null) {
    return `Could not check the current providers: ${uncertainty.latestReadFailure} Select Load provider selection to try again.`;
  }
  return uncertainty.canReconcile
    ? "The provider change may have been saved. Select Load provider selection to check the current selection before making another change."
    : "Return to the other job, then select Load provider selection before making another change.";
}

function draftCards(
  providers: readonly AnalysisProviderListItem[],
  candidates: readonly ProviderSelectionCandidateView[],
  directoryComplete: boolean,
  mutationAllowed: boolean
): readonly ColumnProviderCard[] {
  const providersByRef = new Map(providers.map((provider) => [
    provider.providerRef,
    provider
  ]));
  const candidatesByRef = new Map(candidates.map((candidate) => [
    candidate.providerRef,
    candidate
  ]));
  const orderedCandidates = [
    ...providers.flatMap((provider) => {
      const candidate = candidatesByRef.get(provider.providerRef);
      if (candidate === undefined) return [];
      candidatesByRef.delete(provider.providerRef);
      return [candidate];
    }),
    ...(directoryComplete ? candidatesByRef.values() : [])
  ];
  return orderedCandidates.map((candidate) => {
    const provider = providersByRef.get(candidate.providerRef);
    return {
      providerRef: candidate.providerRef,
      ...(provider === undefined ? {} : { provider }),
      label: provider?.displayName ?? candidate.label,
      selected: candidate.selected,
      editable: directoryComplete,
      editDisabled: !mutationAllowed,
      unadvertised: provider === undefined
    };
  });
}

function directoryCards(
  providers: readonly AnalysisProviderListItem[]
): readonly ColumnProviderCard[] {
  return providers.map((provider) => ({
    providerRef: provider.providerRef,
    provider,
    label: provider.displayName,
    selected: null,
    editable: false,
    editDisabled: true,
    unadvertised: false
  }));
}

function selectionCards(
  providers: readonly AnalysisProviderListItem[],
  selection: readonly ProviderSelectionDisplayItem[] | null,
  directoryComplete: boolean
): readonly ColumnProviderCard[] {
  const selectedRefs = selection === null ? null : refs(selection);
  const cards = new Map<ProviderRef, ColumnProviderCard>();
  for (const provider of providers) {
    cards.set(provider.providerRef, {
      providerRef: provider.providerRef,
      provider,
      label: provider.displayName,
      selected: selectedRefs?.has(provider.providerRef) ?? null,
      editable: false,
      editDisabled: true,
      unadvertised: false
    });
  }
  for (const selected of directoryComplete ? selection ?? [] : []) {
    if (cards.has(selected.providerRef)) continue;
    cards.set(selected.providerRef, {
      providerRef: selected.providerRef,
      label: selected.label,
      selected: true,
      editable: false,
      editDisabled: true,
      unadvertised: true
    });
  }
  return [...cards.values()];
}

function refs(
  providers: readonly Pick<ProviderSelectionDisplayItem, "providerRef">[]
): ReadonlySet<ProviderRef> {
  return new Set(providers.map((provider) => provider.providerRef));
}

function differenceSize(
  left: ReadonlySet<ProviderRef>,
  right: ReadonlySet<ProviderRef>
): number {
  let size = 0;
  for (const ref of left) if (!right.has(ref)) size += 1;
  return size;
}
