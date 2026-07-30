// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  ExecutionAttemptListItem,
  ExecutionAttemptRef
} from "../../../src/api/job-execution-attempt-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { ExecutionAttemptsPanel } from "../../../src/features/workspace/ExecutionAttemptsPanel";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { projectRef, providerRef } from "../helpers/public-api-refs";
import { testExecutionAttemptListCursor } from "../helpers/list-cursor-token";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 2,
  principalRef: "principal:operator",
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job reference", "job:one")
} satisfies JobRequestScope;

afterEach(cleanup);

describe("ExecutionAttemptsPanel", () => {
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
    await userEvent.click(screen.getByRole("button", {
      name: "Load execution attempts"
    }));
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

  it("preserves an untrusted provider failure as inert plain text", () => {
    const message = "<img onerror=alert(1)>\nsecond line";
    render(
      <ExecutionAttemptsPanel
        currentJobScope={SCOPE}
        listState={{
          status: "success",
          ...SCOPE,
          attempts: [failedAttempt(message)],
          cursorHistory: [],
          nextCursor: null
        }}
        onRefresh={vi.fn()}
        onLoadMore={vi.fn()}
      />
    );

    const failureRow = screen.getByText("Provider failure message").parentElement;
    expect(failureRow?.querySelector("dd")?.textContent).toBe(message);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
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
      name: "Load execution attempts"
    }));
    expect(onRefresh).not.toHaveBeenCalled();
    expect(screen.getByText(/identity details conflict/i)).toBeTruthy();
  });
});

function inProgressAttempt(): ExecutionAttemptListItem {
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

function failedAttempt(message: string): ExecutionAttemptListItem {
  return {
    executionAttemptRef: "execution_attempt:failed" as ExecutionAttemptRef,
    providerRef: providerRef("provider:one"),
    state: "failed",
    startedAt: "2026-07-30T10:00:00Z",
    updatedAt: "2026-07-30T10:02:00Z",
    providerCondition: null,
    providerFailure: { code: "provider_error", message }
  };
}
