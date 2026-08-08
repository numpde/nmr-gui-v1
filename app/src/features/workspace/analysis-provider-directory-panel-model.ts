import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { ProjectRef } from "../../api/project-ref";
import type { ProviderRef } from "../../api/provider-ref";
import {
  analysisProviderDiscoveryScope,
  analysisProviderItemsForScope,
  analysisProviderPageTarget,
  type AnalysisProviderDiscoveryState
} from "./analysis-provider-discovery-state";
import {
  sameAnalysisProviderRequestScope,
  type AnalysisProviderRequestScope
} from "./analysis-provider-request-scope";
import { referenceDisplayLabel } from "./reference-display";

export type AnalysisProviderDirectoryContextView =
  | Readonly<{
      kind: "unavailable";
      message: "Choose a project and Analysis kind before loading providers.";
    }>
  | Readonly<{
      kind: "available";
      projectRef: ProjectRef;
      analysisKindRef: AnalysisKindRef;
    }>;

export type AnalysisProviderDirectoryActionView = Readonly<{
  label:
    | "Load providers"
    | "Loading providers"
    | "Loading more providers"
    | "Refresh providers";
  state: "disabled" | "ready" | "busy";
}>;

export type AnalysisProviderDirectoryItemView = Readonly<{
  providerRef: ProviderRef;
  providerLabel: string;
  offeringDescription: string;
  lastHelloAt: string;
}>;

export type AnalysisProviderDirectoryBodyView =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{
      kind: "current";
      failureMessage: string | null;
      providers: readonly AnalysisProviderDirectoryItemView[];
      continuationAvailable: boolean;
    }>;

export type AnalysisProviderDirectoryPanelModel = Readonly<{
  context: AnalysisProviderDirectoryContextView;
  lastRefreshedAt: string | null;
  action: AnalysisProviderDirectoryActionView;
  body: AnalysisProviderDirectoryBodyView;
}>;

export type AnalysisProviderDirectoryPanelModelInput = Readonly<{
  state: AnalysisProviderDiscoveryState;
  currentScope: AnalysisProviderRequestScope | undefined;
}>;

function failureMessage(
  state: Exclude<
    AnalysisProviderDiscoveryState,
    { status: "idle" | "running" | "success" }
  >
): string {
  if ("title" in state) {
    return `Provider discovery failed (${state.httpStatus}): ${state.title}`;
  }
  return state.status === "response-too-large"
    ? `${state.message} (${state.httpStatus})`
    : state.message;
}

export function analysisProviderDirectoryPanelModel(
  input: AnalysisProviderDirectoryPanelModelInput
): AnalysisProviderDirectoryPanelModel {
  const context: AnalysisProviderDirectoryContextView =
    input.currentScope === undefined
      ? Object.freeze({
          kind: "unavailable",
          message: "Choose a project and Analysis kind before loading providers."
        })
      : Object.freeze({
          kind: "available",
          projectRef: input.currentScope.projectRef,
          analysisKindRef: input.currentScope.analysisKindRef
        });
  const publishedScope = analysisProviderDiscoveryScope(input.state);
  const current = input.currentScope !== undefined &&
    publishedScope !== undefined &&
    sameAnalysisProviderRequestScope(publishedScope, input.currentScope);
  const running = current && input.state.status === "running";
  const lastRefreshedAt = current && input.state.status !== "idle"
    ? input.state.lastRefreshedAt ?? null
    : null;
  const action: AnalysisProviderDirectoryActionView = Object.freeze({
    label: input.currentScope === undefined || !current || input.state.status === "idle"
      ? "Load providers"
      : running
        ? input.state.loadingCursor === undefined
          ? "Loading providers"
          : "Loading more providers"
        : "Refresh providers",
    state: input.currentScope === undefined
      ? "disabled"
      : running && input.state.loadingCursor === undefined
        ? "busy"
        : "ready"
  });
  if (!current || input.state.status === "idle") {
    return Object.freeze({
      context,
      lastRefreshedAt,
      action,
      body: Object.freeze({ kind: "hidden" })
    });
  }
  const providers = analysisProviderItemsForScope(
    input.state,
    input.currentScope
  );
  const items = Object.freeze(providers.map((provider) => Object.freeze({
    providerRef: provider.providerRef,
    providerLabel: referenceDisplayLabel(provider.providerRef, {
      displayName: provider.displayName,
      description: provider.providerDescription
    }),
    offeringDescription: provider.offeringDescription,
    lastHelloAt: provider.lastHelloAt
  })));
  const failure = input.state.status !== "running" &&
      input.state.status !== "success"
    ? failureMessage(input.state)
    : null;
  return Object.freeze({
    context,
    lastRefreshedAt,
    action,
    body: Object.freeze({
      kind: "current",
      failureMessage: failure,
      providers: items,
      continuationAvailable: analysisProviderPageTarget(input.state) !== undefined
    })
  });
}
