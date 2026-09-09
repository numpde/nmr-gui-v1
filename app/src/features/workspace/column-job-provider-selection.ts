import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";
import type { ProviderRef } from "../../api/provider-ref";
import type {
  JobProviderSelectionPanelModel,
  JobProviderSelectionUncertaintyView,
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
}>;

export type ColumnJobProviderSelection = Readonly<{
  visible: boolean;
  recovery: JobProviderSelectionUncertaintyView | null;
  cards: readonly ColumnProviderCard[];
  state:
    | Readonly<{ kind: "unknown"; message: string; loading: boolean }>
    | Readonly<{ kind: "ready"; selectedProviders: readonly ProviderSelectionDisplayItem[]; editDisabled: boolean }>
    | Readonly<{ kind: "editing"; selectedProviders: readonly ProviderSelectionDisplayItem[]; saveDisabled: boolean }>
    | Readonly<{ kind: "saving"; selectedProviders: readonly ProviderSelectionDisplayItem[] }>
    | Readonly<{ kind: "unconfirmed" }>;
}>;

/** Keeps recovery tied to its original Job even when membership is hidden or a different Job is displayed. */
export function columnJobProviderSelection(
  model: JobProviderSelectionPanelModel,
  providerDirectory: JobProviderSelectionDirectory,
  { beginEditAllowed, showJobMembership }: Readonly<{ beginEditAllowed: boolean; showJobMembership: boolean }>
): ColumnJobProviderSelection {
  const recovery = model.kind === "hidden" ? null : model.uncertainty;
  if (!showJobMembership || model.kind === "hidden" || model.context.kind !== "job") {
    return {
      visible: false,
      recovery,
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
  const names = new Map(availableProviders.map((provider) => [provider.providerRef, provider.displayName]));
  const selectedProviders = (intended ?? []).map(({ providerRef }) => ({
    providerRef, label: names.get(providerRef) ?? providerRef
  }));

  const cards = !directoryApplicable
    ? selectionCards(providerDirectory.providers, intended, false)
    : editor.kind === "draft"
      ? draftCards(
          availableProviders,
          editor.candidates,
          directoryComplete,
          model.mutationAllowed
        )
      : selectionCards(availableProviders, intended, directoryComplete);
  const presentation = { visible: true, cards, recovery };
  if (recovery?.canReconcile) {
    return {
      ...presentation,
      state: { kind: "unconfirmed" }
    };
  }
  if (editor.kind === "preparing" || editor.kind === "running") {
    return {
      ...presentation,
      state: {
        kind: "saving",
        selectedProviders
      }
    };
  }
  if (
    editor.kind === "draft" || editor.kind === "preview" ||
    editor.kind === "preparation-failed"
  ) {
    const intendedRefs = refs(intended ?? []);
    return {
      ...presentation,
      state: {
        kind: "editing",
        selectedProviders,
        saveDisabled: !directoryComplete || !model.mutationAllowed ||
          (editor.kind === "draft" &&
            differenceSize(intendedRefs, currentRefs) === 0 &&
            differenceSize(currentRefs, intendedRefs) === 0)
      }
    };
  }
  if (model.readAction.state === "busy" || model.failureMessage !== null) {
    return {
      ...presentation,
      state: {
        kind: "unknown",
        message: model.failureMessage ?? "Loading provider selection.",
        loading: model.readAction.state === "busy"
      }
    };
  }
  if (current === null) {
    return {
      ...presentation,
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
    ...presentation,
    state: {
      kind: "ready",
      selectedProviders,
      editDisabled: editDisabled || !beginEditAllowed ||
        (providerDirectory.kind === "other-analysis"
          ? !providerDirectory.jobAnalysisSelectable
          : !directoryComplete)
    }
  };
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
      editDisabled: !mutationAllowed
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
    editDisabled: true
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
      editDisabled: true
    });
  }
  for (const selected of directoryComplete ? selection ?? [] : []) {
    if (cards.has(selected.providerRef)) continue;
    cards.set(selected.providerRef, {
      providerRef: selected.providerRef,
      label: selected.label,
      selected: true,
      editable: false,
      editDisabled: true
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
