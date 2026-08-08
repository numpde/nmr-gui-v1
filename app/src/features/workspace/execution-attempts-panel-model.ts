import type { ExecutionAttemptListItem } from "../../api/job-execution-attempt-list";
import type { ExecutionAttemptRef } from "../../api/execution-attempt-ref";
import type { JobRef } from "../../api/job-ref";
import type { ProviderRef } from "../../api/provider-ref";
import type { SelectedJobResourceSelection } from "./selected-job-state";
import {
  executionAttemptPageTarget,
  executionAttemptRequestScope,
  type ExecutionAttemptListState
} from "./execution-attempt-list-state";
import { sameJobRequestScope } from "./job-request-scope";
import { stateSentence } from "./state-display";

export type ExecutionAttemptsContextView =
  | Readonly<{ kind: "identity-conflict"; jobRef: JobRef }>
  | Readonly<{ kind: "no-job" }>
  | Readonly<{ kind: "job"; jobRef: JobRef; description?: string | undefined }>;

export type ExecutionAttemptsHeaderView = Readonly<{
  actionLabel: "Load execution attempts" | "Refresh execution attempts";
  blocked: boolean;
  busy: boolean;
  lastRefreshedAt: string | null;
}>;

export type ExecutionAttemptItemView = Readonly<{
  executionAttemptRef: ExecutionAttemptRef;
  providerRef: ProviderRef;
  state: string;
  startedAt: string;
  updatedAt: string;
  providerEvidence:
    | Readonly<{ kind: "not-applicable" }>
    | Readonly<{ kind: "none-reported"; message: "None reported" }>
    | Readonly<{ kind: "condition"; code: string; observedAt: string }>
    | Readonly<{ kind: "failure"; code: string; message: string }>;
}>;

export type ExecutionAttemptsPanelModel = Readonly<{
  context: ExecutionAttemptsContextView;
  header: ExecutionAttemptsHeaderView;
  body:
    | Readonly<{ kind: "idle" }>
    | Readonly<{
        kind: "content";
        statusMessage: string | null;
        items: readonly ExecutionAttemptItemView[];
        failure: Readonly<{
          message: string;
          command: "refresh" | "continue";
          label: "Retry loading attempts" | "Load execution attempts again";
          disabled: boolean;
        }> | null;
        continuation: Readonly<{ state: "ready" | "busy" }> | null;
      }>;
}>;

type CurrentSelection = Extract<
  SelectedJobResourceSelection,
  { currentJobScope: unknown }
>;

function freeze<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
}

function contextForSelection(
  selection: SelectedJobResourceSelection,
  description?: string
): ExecutionAttemptsContextView {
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

function itemView(item: ExecutionAttemptListItem): ExecutionAttemptItemView {
  const providerEvidence = item.state === "in_progress"
    ? item.providerCondition === null
      ? freeze({ kind: "none-reported" as const, message: "None reported" as const })
      : freeze({
          kind: "condition" as const,
          code: item.providerCondition.code,
          observedAt: item.providerCondition.observedAt
        })
    : item.state === "failed"
      ? freeze({
          kind: "failure" as const,
          code: item.providerFailure.code,
          message: item.providerFailure.message
        })
      : freeze({ kind: "not-applicable" as const });
  return freeze({
    executionAttemptRef: item.executionAttemptRef,
    providerRef: item.providerRef,
    state: stateSentence(item.state),
    startedAt: item.startedAt,
    updatedAt: item.updatedAt,
    providerEvidence
  });
}

function statusMessage(
  state: Exclude<ExecutionAttemptListState, { status: "idle" }>,
  count: number
): string {
  if (state.status === "running" && state.loadingCursor !== undefined) {
    return `Loading more execution attempts. ${count} already loaded.`;
  }
  if (state.status === "running" && count === 0) {
    return "Loading execution attempts.";
  }
  if (state.status === "success" && count === 0) {
    return "No execution attempts.";
  }
  if (state.status === "running") {
    return `Refreshing execution attempts. ${count} previously loaded attempt${count === 1 ? " remains" : "s remain"} visible.`;
  }
  if (state.status === "error") {
    if (count === 0) return "";
    return `${count} previously loaded execution attempt${count === 1 ? " remains" : "s remain"} visible.`;
  }
  return `${count} execution attempt${count === 1 ? "" : "s"}.`;
}

export function executionAttemptsPanelModel(
  input: Readonly<{
    state: ExecutionAttemptListState;
    selection: SelectedJobResourceSelection;
    jobDescription?: string | undefined;
  }>
): ExecutionAttemptsPanelModel {
  const context = contextForSelection(input.selection, input.jobDescription);
  const currentSelection = input.selection.currentJobScope === undefined
    ? undefined
    : input.selection as CurrentSelection;
  const publishedScope = executionAttemptRequestScope(input.state);
  const current = currentSelection !== undefined &&
    publishedScope !== undefined &&
    sameJobRequestScope(publishedScope, currentSelection.currentJobScope);
  const visibleState = current ? input.state : { status: "idle" as const };
  const blocked = currentSelection === undefined;
  const header = freeze({
    actionLabel: visibleState.status === "idle"
      ? "Load execution attempts" as const
      : "Refresh execution attempts" as const,
    blocked,
    busy: visibleState.status === "running" &&
      visibleState.loadingCursor === undefined,
    lastRefreshedAt: visibleState.status === "idle"
      ? null
      : visibleState.lastRefreshedAt ?? null
  });
  if (visibleState.status === "idle") {
    return freeze({ context, header, body: freeze({ kind: "idle" as const }) });
  }
  const items = freeze(visibleState.attempts.map(itemView));
  const failure = visibleState.status === "error"
    ? freeze({
        message: visibleState.message,
        command: visibleState.cause === "request-failure" &&
            visibleState.retryCursor !== undefined
          ? "continue" as const
          : "refresh" as const,
        label: visibleState.cause === "request-failure" &&
            visibleState.retryCursor !== undefined
          ? "Retry loading attempts" as const
          : "Load execution attempts again" as const,
        disabled: visibleState.cause === "request-failure" &&
            visibleState.retryCursor !== undefined
          ? executionAttemptPageTarget(visibleState) === undefined
          : !current
      })
    : null;
  const continuation = visibleState.status === "success" &&
      visibleState.nextCursor !== null
    ? freeze({ state: "ready" as const })
    : visibleState.status === "running" &&
        visibleState.loadingCursor !== undefined
      ? freeze({ state: "busy" as const })
      : null;
  return freeze({
    context,
    header,
    body: freeze({
      kind: "content" as const,
      statusMessage: statusMessage(visibleState, items.length),
      items,
      failure,
      continuation
    })
  });
}
