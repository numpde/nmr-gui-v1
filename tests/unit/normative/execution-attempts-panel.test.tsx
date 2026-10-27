// @vitest-environment jsdom
import { refreshResource } from "../helpers/refreshable-resource";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  ExecutionAttemptListItem,
  ExecutionAttemptRef
} from "../../../src/api/job-execution-attempt-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { ColumnExecutionAttempt } from "../../../src/features/workspace/ColumnExecutionAttempt";
import { schema as executionAttemptConditionSchema } from "../../../src/generated/nmr-api/schema-ExecutionAttemptConditionCode";
import { ExecutionAttemptsPanel as DetachedExecutionAttemptsPanel } from "../../../src/features/workspace/ExecutionAttemptsPanel";
import { executionAttemptsPanelModel } from "../../../src/features/workspace/execution-attempts-panel-model";
import { executionAttemptPageTarget } from "../../../src/features/workspace/execution-attempt-list-state";
import type { ExecutionAttemptListState } from "../../../src/features/workspace/execution-attempt-list-state";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { principalRef, projectRef, providerRef } from "../helpers/public-api-refs";
import { testExecutionAttemptListCursor } from "../helpers/list-cursor-token";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 2,
  principalRef: principalRef("principal:operator"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job reference", "job:one")
} satisfies JobRequestScope;

afterEach(cleanup);

function ExecutionAttemptsPanel(props: {
  currentJobScope?: JobRequestScope | undefined;
  identityConflictJobRef?: ReturnType<typeof requireJobRef>;
  listState: ExecutionAttemptListState;
  onRefresh: () => void;
  onLoadMore: (target: unknown) => void;
}) {
  return (
    <DetachedExecutionAttemptsPanel refreshResource={refreshResource(props.onRefresh)}
      manualReadStatus="ready"
      model={executionAttemptsPanelModel({
        state: props.listState,
        selection: props.identityConflictJobRef !== undefined
          ? { identityConflictJobRef: props.identityConflictJobRef }
          : props.currentJobScope === undefined
            ? {}
            : { currentJobScope: props.currentJobScope }
      })}
      actions={{
        onRefresh: props.onRefresh,
        onContinue: () => {
          const target = executionAttemptPageTarget(props.listState);
          if (target !== undefined) props.onLoadMore(target);
        }
      }}
    />
  );
}

describe("ExecutionAttemptsPanel", () => {
  for (const surface of ["panel", "column"] as const) {
    function show(attempt: ExecutionAttemptListItem) {
      return render(surface === "column"
        ? <ColumnExecutionAttempt attempt={attempt} identityColorKey={0} />
        : <ExecutionAttemptsPanel currentJobScope={SCOPE}
            listState={{ status: "success", ...SCOPE, attempts: [attempt], cursorHistory: [], nextCursor: null }}
            onRefresh={vi.fn()} onLoadMore={vi.fn()} />);
    }

    it(`${surface} explains the observation limit when no condition was received`, () => {
      show({ ...inProgressAttempt(), state: "in_progress", providerCondition: null });
      expect(screen.getByText(/We can’t confirm whether this run is still progressing/)).toBeTruthy();
      expect(screen.getByText(/If it stays unchanged longer than expected/)).toBeTruthy();
      expect(screen.getByText(/contact the provider operator and include this Attempt reference/)).toBeTruthy();
    });

    for (const state of ["retrying", "reconciling", "held"] as const) {
      it(`${surface} presents the API-owned ${state} explanation and next action`, () => {
        const catalog = executionAttemptConditionSchema.providerConditions as {
          conditions: Record<string, { code: string; message: string; next_action: string }>;
        };
        expect(catalog).toBeDefined();
        const condition = catalog.conditions[state]!;
        const result = show({ ...inProgressAttempt(), state: "in_progress", providerCondition: {
          code: condition.code, observedAt: "2026-07-30T10:02:00Z"
        } });
        expect(screen.getByText(condition.message)).toBeTruthy();
        expect(screen.getByText(condition.next_action)).toBeTruthy();
        expect(screen.getByText(condition.code)).toBeTruthy();
        expect(result.container.querySelector('time[datetime="2026-07-30T10:02:00Z"]')).toBeTruthy();
      });
    }

    it(`${surface} keeps unknown codes visible without inventing meaning`, () => {
      show(inProgressAttempt());
      expect(screen.getByText("temporarily_unavailable")).toBeTruthy();
      expect(screen.queryByText(/We can’t confirm whether this run is still progressing/)).toBeNull();
    });

    it.each(["expired", "succeeded", "failed"] as const)(`${surface} does not attach reporting conditions to %s Attempts`, (state) => {
      show(state === "failed"
        ? { ...expiredAttempt(), state, providerFailure: { code: "input_rejected", message: "Input could not be prepared." } }
        : { ...expiredAttempt(), state });
      expect(screen.queryByText(/We can’t confirm whether this run is still progressing/)).toBeNull();
      expect(screen.queryByText("temporarily_unavailable")).toBeNull();
    });
  }

  it("shows when the current execution-attempt list was refreshed", () => {
    render(
      <ExecutionAttemptsPanel
        currentJobScope={SCOPE}
        listState={{
          status: "success",
          ...SCOPE,
          attempts: [],
          cursorHistory: [],
          nextCursor: null,
          lastRefreshedAt: "2026-08-08T09:00:00Z"
        }}
        onRefresh={vi.fn()}
        onLoadMore={vi.fn()}
      />
    );

    expect(screen.getByText(/Last refreshed/).querySelector("time")
      ?.getAttribute("datetime")).toBe("2026-08-08T09:00:00Z");
  });

  it("requires an explicit operator action for the initial read", async () => {
    const onRefresh = vi.fn();
    render(
      <ExecutionAttemptsPanel
        currentJobScope={SCOPE}
        listState={{ status: "idle" }}
        onRefresh={onRefresh}
        onLoadMore={vi.fn()}
      />
    );

    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
    const refresh = screen.getByRole("button", {
      name: "Refresh execution attempts"
    });
    expect(refresh.getAttribute("title")).toContain(refresh.getAttribute("aria-label"));
    await userEvent.click(refresh);
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("renders provider condition semantics without making a health claim", () => {
    render(
      <ExecutionAttemptsPanel
        currentJobScope={SCOPE}
        listState={{
          status: "success",
          ...SCOPE,
          attempts: [inProgressAttempt()],
          cursorHistory: [],
          nextCursor: null
        }}
        onRefresh={vi.fn()}
        onLoadMore={vi.fn()}
      />
    );

    expect(screen.getByText("temporarily_unavailable")).toBeTruthy();
    expect(screen.getByText(
      /does not prove current provider health or availability/i
    )).toBeTruthy();
    expect(screen.queryByText(/provider is healthy/i)).toBeNull();
  });

  it("renders an expired Attempt without provider evidence", () => {
    render(
      <ExecutionAttemptsPanel
        currentJobScope={SCOPE}
        listState={{
          status: "success",
          ...SCOPE,
          attempts: [expiredAttempt()],
          cursorHistory: [],
          nextCursor: null
        }}
        onRefresh={vi.fn()}
        onLoadMore={vi.fn()}
      />
    );

    expect(screen.getByText("Expired", { exact: true })).toBeTruthy();
    expect(screen.queryByText("Provider condition code")).toBeNull();
    expect(screen.queryByText("Provider failure code")).toBeNull();
  });

  it("states when no execution attempts were found", () => {
    render(
      <ExecutionAttemptsPanel
        currentJobScope={SCOPE}
        listState={{
          status: "success",
          ...SCOPE,
          attempts: [],
          cursorHistory: [],
          nextCursor: null
        }}
        onRefresh={vi.fn()}
        onLoadMore={vi.fn()}
      />
    );

    expect(screen.getByText("No execution attempts.")).toBeTruthy();
  });

  it("keeps pagination available after an accepted empty page", async () => {
    const onLoadMore = vi.fn();
    render(
      <ExecutionAttemptsPanel
        currentJobScope={SCOPE}
        listState={{
          status: "success",
          ...SCOPE,
          attempts: [],
          cursorHistory: [],
          nextCursor: testExecutionAttemptListCursor("page_two")
        }}
        onRefresh={vi.fn()}
        onLoadMore={onLoadMore}
      />
    );

    expect(screen.getByText("No execution attempts.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", {
      name: "Load more execution attempts"
    }));
    expect(onLoadMore).toHaveBeenCalledWith({
      kind: "continuation",
      scope: SCOPE,
      cursor: "page_two",
      consumedCursors: []
    });
  });

  it("blocks reads when selected Job identity conflicts", async () => {
    const onRefresh = vi.fn();
    render(
      <ExecutionAttemptsPanel
        identityConflictJobRef={SCOPE.jobRef}
        listState={{ status: "idle" }}
        onRefresh={onRefresh}
        onLoadMore={vi.fn()}
      />
    );

    await userEvent.click(screen.getByRole("button", {
      name: "Refresh execution attempts"
    }));
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.getByText(/identity details conflict/i)).toBeTruthy();
  });
});

function inProgressAttempt(): Extract<ExecutionAttemptListItem, { state: "in_progress" }> {
  return {
    executionAttemptRef: "execution_attempt:one" as ExecutionAttemptRef,
    providerRef: providerRef("provider:one"),
    state: "in_progress",
    startedAt: "2026-07-30T10:00:00Z",
    updatedAt: "2026-07-30T10:02:00Z",
    providerCondition: {
      code: "temporarily_unavailable",
      observedAt: "2026-07-30T10:02:00Z"
    }
  };
}

function expiredAttempt(): Extract<ExecutionAttemptListItem, { state: "expired" }> {
  return {
    executionAttemptRef: "execution_attempt:one" as ExecutionAttemptRef,
    providerRef: providerRef("provider:one"),
    state: "expired",
    startedAt: "2026-07-30T10:00:00Z",
    updatedAt: "2026-07-30T10:02:00Z",
    providerCondition: null
  };
}
