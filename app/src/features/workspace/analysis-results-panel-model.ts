import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { ExecutionAttemptRef } from "../../api/execution-attempt-ref";
import type { JobRef } from "../../api/job-ref";
import type { ProviderRef } from "../../api/provider-ref";
import type { ResultSchemaId } from "../../api/result-schema-id";
import type { Sha256Fingerprint } from "../../api/sha256-fingerprint";
import type { SelectedJobResourceSelection } from "./selected-job-state";
import {
  analysisResultPageTarget,
  analysisResultReadTarget,
  analysisResultReadRequestScope,
  analysisResultReadRetryTarget,
  analysisResultRequestScope,
  type AnalysisResultListState,
  type AnalysisResultReadState,
  type AnalysisResultState
} from "./analysis-result-state";
import { sameJobRequestScope } from "./job-request-scope";
import { formatByteCount } from "../../ui/format-byte-count";
import { resultPresentationSource, type ResultPresentationSource } from "./result-presentation/result-presentation-source";

export type AnalysisResultsContextView =
  | Readonly<{ kind: "identity-conflict"; jobRef: JobRef }>
  | Readonly<{ kind: "no-job" }>
  | Readonly<{ kind: "job"; jobRef: JobRef; description?: string | undefined }>;

export type AnalysisResultsHeaderView = Readonly<{
  actionLabel: "Load results" | "Refresh results";
  blocked: boolean;
  busy: boolean;
  lastRefreshedAt: string | null;
}>;

export type AnalysisResultItemView = Readonly<{
  analysisResultRef: AnalysisResultRef;
  providerRef: ProviderRef;
  createdAt: string;
  resultSchemaId: ResultSchemaId;
  formattedByteLength: string;
  executionAttemptRef: ExecutionAttemptRef;
  resultFingerprint: Sha256Fingerprint;
  openDisabled: boolean;
}>;

export type AnalysisResultReadView =
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "running"; message: "Loading and verifying result." }>
  | Readonly<{ kind: "error"; message: string; retryEnabled: boolean }>
  | Readonly<{ kind: "success"; source: ResultPresentationSource }>;

export type AnalysisResultsPanelModel = Readonly<{
  context: AnalysisResultsContextView;
  header: AnalysisResultsHeaderView;
  body:
    | Readonly<{ kind: "idle" }>
    | Readonly<{
        kind: "content";
        statusMessage: string | null;
        items: readonly AnalysisResultItemView[];
        failure: Readonly<{
          message: string;
          command: "refresh" | "continue";
          label: "Load results again" | "Retry loading more results";
          disabled: boolean;
        }> | null;
        continuation: Readonly<{ state: "ready" | "busy" }> | null;
      }>;
  resultRead: AnalysisResultReadView;
}>;

function freeze<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
}

function contextForSelection(
  selection: SelectedJobResourceSelection,
  description?: string
): AnalysisResultsContextView {
  if (selection.identityConflictJobRef !== undefined) {
    return freeze({
      kind: "identity-conflict" as const,
      jobRef: selection.identityConflictJobRef
    });
  }
  if (selection.currentJobScope === undefined) return freeze({ kind: "no-job" as const });
  return freeze({
    kind: "job" as const,
    jobRef: selection.currentJobScope.jobRef,
    ...(description === undefined ? {} : { description })
  });
}

function listSummary(
  state: Exclude<AnalysisResultListState, { status: "idle" }>,
  count: number
): string {
  if (state.status === "running" && state.loadingCursor !== undefined) {
    return `Loading more results. ${count} already loaded.`;
  }
  if (state.status === "running" && count === 0) return "Loading results.";
  if (state.status === "success" && count === 0) return "No results.";
  if (state.status === "running") {
    return `Refreshing results. ${count} previously loaded result${count === 1 ? " remains" : "s remain"} visible.`;
  }
  if (state.status === "error") {
    return count === 0
      ? ""
      : `${count} previously loaded result${count === 1 ? " remains" : "s remain"} visible.`;
  }
  return `${count} result${count === 1 ? "" : "s"}.`;
}

function itemView(
  item: AnalysisResultListItem,
  openDisabled: boolean
): AnalysisResultItemView {
  return freeze({
    analysisResultRef: item.analysisResultRef,
    providerRef: item.providerRef,
    createdAt: item.createdAt,
    resultSchemaId: item.resultSchemaId,
    formattedByteLength: formatByteCount(item.resultByteLength),
    executionAttemptRef: item.executionAttemptRef,
    resultFingerprint: item.resultFingerprint,
    openDisabled
  });
}

function readView(
  list: AnalysisResultListState,
  read: AnalysisResultReadState,
  current: boolean
): AnalysisResultReadView {
  if (!current || read.status === "idle") return freeze({ kind: "idle" as const });
  if (read.status === "running") {
    return freeze({ kind: "running" as const, message: "Loading and verifying result." as const });
  }
  if (read.status === "error") {
    const retryEnabled = analysisResultReadRetryTarget(list, read) !== undefined;
    return freeze({ kind: "error" as const, message: read.message, retryEnabled });
  }
  return freeze({ kind: "success" as const, source: resultPresentationSource(read.response) });
}

export type AnalysisResultsPanelModelInput = Readonly<{
  state: AnalysisResultState;
  selection: SelectedJobResourceSelection;
  jobDescription?: string | undefined;
}>;

export function analysisResultsPanelModel(input: AnalysisResultsPanelModelInput): AnalysisResultsPanelModel {
  const context = contextForSelection(input.selection, input.jobDescription);
  const currentScope = input.selection.currentJobScope;
  const listScope = analysisResultRequestScope(input.state.list);
  const listCurrent = currentScope !== undefined &&
    listScope !== undefined &&
    sameJobRequestScope(listScope, currentScope);
  const visibleList = listCurrent ? input.state.list : { status: "idle" as const };
  const readScope = analysisResultReadRequestScope(input.state.read);
  const readCurrent = currentScope !== undefined &&
    readScope !== undefined &&
    sameJobRequestScope(readScope, currentScope);
  const header = freeze({
    actionLabel: visibleList.status === "idle" ? "Load results" as const : "Refresh results" as const,
    blocked: currentScope === undefined,
    busy: visibleList.status === "running" && visibleList.loadingCursor === undefined,
    lastRefreshedAt: visibleList.status === "idle"
      ? null
      : visibleList.lastRefreshedAt ?? null
  });
  const resultRead = readView(visibleList, readCurrent ? input.state.read : { status: "idle" }, readCurrent);
  if (visibleList.status === "idle") {
    return freeze({ context, header, body: freeze({ kind: "idle" as const }), resultRead });
  }
  const items = freeze(visibleList.results.map((item) => {
    const target = analysisResultReadTarget(visibleList, item);
    return itemView(item, target === undefined || resultRead.kind === "running");
  }));
  const pageAvailable = listCurrent && analysisResultPageTarget(input.state.list) !== undefined;
  const failure = visibleList.status === "error"
    ? freeze({
        message: visibleList.message,
        command: visibleList.retryCursor === undefined ? "refresh" as const : "continue" as const,
        label: visibleList.retryCursor === undefined
          ? "Load results again" as const
          : "Retry loading more results" as const,
        disabled: visibleList.retryCursor === undefined
          ? currentScope === undefined
          : !pageAvailable
      })
    : null;
  const continuation = visibleList.status === "success" && visibleList.nextCursor !== null
    ? freeze({ state: "ready" as const })
    : visibleList.status === "running" && visibleList.loadingCursor !== undefined
      ? freeze({ state: "busy" as const })
      : null;
  return freeze({
    context,
    header,
    body: freeze({
      kind: "content" as const,
      statusMessage: listSummary(visibleList, items.length),
      items,
      failure,
      continuation
    }),
    resultRead
  });
}
