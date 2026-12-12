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
  mutationDisabledReason?: string | undefined;
  recovery: JobProviderSelectionUncertaintyView | null;
  cards: readonly ColumnProviderCard[];
  state:
    | Readonly<{ kind: "unknown"; failureMessage: string | null; loading: boolean; selectedProviders?: readonly ProviderSelectionDisplayItem[] }>
    | Readonly<{ kind: "ready"; selectedProviders: readonly ProviderSelectionDisplayItem[]; editDisabled: boolean }>
    | Readonly<{ kind: "observed"; selectedProviders: readonly ProviderSelectionDisplayItem[]; editDisabled: boolean; message: string }>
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
      state: { kind: "unknown", failureMessage: null, loading: false }
    };
  }

  const current = model.currentSelection;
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
    ? directoryCards(providerDirectory.providers, intended)
    : editor.kind === "draft"
      ? draftCards(
          availableProviders,
          editor.candidates,
          directoryComplete,
          model.mutationDisabledReason
        )
      : selectionCards(availableProviders, intended);
  const presentation = { visible: true, cards, recovery, mutationDisabledReason: model.mutationDisabledReason };
  if (recovery?.canReconcile) {
    return {
      ...presentation,
      state: { kind: "unconfirmed" }
    };
  }
  if (model.readAction.state === "busy" || model.failureMessage !== null) {
    return {
      ...presentation,
      state: {
        kind: "unknown",
        failureMessage: model.failureMessage,
        loading: model.readAction.state === "busy",
        ...(current === null ? {} : { selectedProviders })
      }
    };
  }
  if (current === null) {
    return {
      ...presentation,
      state: {
        kind: "unknown",
        failureMessage: null,
        loading: false
      }
    };
  }
  const editingBlocked = !beginEditAllowed ||
    (providerDirectory.kind === "other-analysis"
      ? !providerDirectory.jobAnalysisSelectable : !directoryComplete);
  // Classify every semantic editor outcome. Observing current membership does
  // not turn an uncertain mutation into a confirmed write.
  switch (editor.kind) {
    case "preparing":
    case "running":
      return { ...presentation, state: { kind: "saving", selectedProviders } };
    case "draft":
    case "preview":
    case "preparation-failed": // Definitive failure is delivered by notification.
      return { ...presentation, state: {
        kind: "editing", selectedProviders,
        saveDisabled: !directoryComplete || model.mutationDisabledReason !== undefined ||
          (editor.kind === "draft" && editor.reviewDisabled)
      } };
    case "observed":
      return { ...presentation, state: {
        kind: "observed", selectedProviders, message: editor.message,
        editDisabled: editingBlocked || editor.editDisabled
      } };
    case "edit":
    case "rejected": // Definitive rejection is delivered by notification.
    case "hidden":
      return { ...presentation, state: {
        kind: "ready", selectedProviders,
        editDisabled: editingBlocked || (editor.kind === "edit" ? editor.disabled
          : editor.kind === "rejected" ? editor.editDisabled : true)
      } };
  }
}

function draftCards(
  providers: readonly AnalysisProviderListItem[],
  candidates: readonly ProviderSelectionCandidateView[],
  directoryComplete: boolean,
  mutationDisabledReason: string | undefined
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
    ...[...candidatesByRef.values()].filter((candidate) => directoryComplete || candidate.selected)
  ];
  return orderedCandidates.map((candidate) => {
    const provider = providersByRef.get(candidate.providerRef);
    return {
      providerRef: candidate.providerRef,
      ...(provider === undefined ? {} : { provider }),
      label: provider?.displayName ?? candidate.label,
      selected: candidate.selected,
      editable: directoryComplete,
      editDisabled: mutationDisabledReason !== undefined
    };
  });
}

function directoryCards(
  providers: readonly AnalysisProviderListItem[],
  selection: readonly ProviderSelectionDisplayItem[] | null = null
): readonly ColumnProviderCard[] {
  const selectedRefs = selection === null ? null : refs(selection);
  return providers.map((provider) => ({
    providerRef: provider.providerRef,
    provider,
    label: provider.displayName,
    selected: selectedRefs?.has(provider.providerRef) ?? null,
    editable: false,
    editDisabled: true
  }));
}

function selectionCards(
  providers: readonly AnalysisProviderListItem[],
  selection: readonly ProviderSelectionDisplayItem[] | null
): readonly ColumnProviderCard[] {
  const cards = new Map(directoryCards(providers, selection).map(card => [card.providerRef, card]));
  for (const selected of selection ?? []) {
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
