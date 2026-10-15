// @vitest-environment jsdom
import { refreshResource } from "../helpers/refreshable-resource";
import {
  cleanup,
  fireEvent,
  render,
  screen
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import {
  JobListPanel as DetachedJobListPanel,
  type JobListPanelActions
} from "../../../src/features/workspace/JobListPanel";
import type { JobListPanelModel } from "../../../src/features/workspace/job-list-panel-model";

function JobListPanel(props: { model: JobListPanelModel; actions: JobListPanelActions }) {
  return <DetachedJobListPanel {...props} refreshResource={refreshResource(props.actions.onRefresh)} />;
}

const JOB_REF = requireJobRef(
  "test Job",
  "job:11111111111111111111111111111111"
);

afterEach(cleanup);

function actions(): JobListPanelActions {
  return {
    onRefresh: vi.fn(),
    onContinue: vi.fn(),
    onSelect: vi.fn()
  };
}

function contentModel(): JobListPanelModel {
  return {
    readBlocked: false,
    header: {
      busy: false,
      lastRefreshedAt: null,
      context: {
        kind: "selected-project",
        projectRef: projectRef("project:one")
      }
    },
    body: {
      kind: "content",
      failure: null,
      summaryMessage: "1 job.",
      items: [{
        jobRef: JOB_REF,
        description: "Example Job",
        createdAt: "2026-07-18T12:00:00Z",
        analysisKindRef: analysisKindRef("test"),
        state: "open"
      }],
      selectedJobRef: null,
      selectionDisabled: false,
      continuation: { state: "ready" }
    }
  };
}

describe("Job-list panel", () => {
  it("shows when the current Job list was refreshed", () => {
    const base = contentModel();
    render(<JobListPanel
      model={{
        ...base,
        header: {
          ...base.header,
          lastRefreshedAt: "2026-08-08T09:00:00Z"
        }
      }}
      actions={actions()}
    />);

    expect(screen.getByText(/Last refreshed/).querySelector("time")
      ?.getAttribute("datetime")).toBe("2026-08-08T09:00:00Z");
  });

  it("routes refresh and continuation commands", () => {
    const callbacks = actions();
    render(<JobListPanel model={contentModel()} actions={callbacks} />);

    const refresh = screen.getByRole("button", { name: "Refresh jobs" });
    expect(refresh.getAttribute("title")).toContain(refresh.getAttribute("aria-label"));
    fireEvent.click(refresh);
    fireEvent.click(screen.getByRole("button", { name: "Load more jobs" }));

    expect(callbacks.onRefresh).toHaveBeenCalledTimes(1);
    expect(callbacks.onContinue).toHaveBeenCalledTimes(1);
  });

  it("emits only a known branded Job reference", () => {
    const callbacks = actions();
    render(<JobListPanel model={contentModel()} actions={callbacks} />);
    const radio = screen.getByRole("radio", { name: /Example Job/ });

    radio.setAttribute("value", "job:unknown");
    fireEvent.click(radio);
    expect(callbacks.onSelect).not.toHaveBeenCalled();
    radio.setAttribute("value", JOB_REF);
    fireEvent.click(radio);
    expect(callbacks.onSelect).toHaveBeenCalledWith(JOB_REF);
  });

  it("preserves blocked and busy header behavior", () => {
    const callbacks = actions();
    const model: JobListPanelModel = {
      readBlocked: true,
      header: {
        busy: true,
        lastRefreshedAt: null,
        context: {
          kind: "selected-project",
          projectRef: projectRef("project:one")
        }
      },
      body: { kind: "initial-loading", message: "Loading jobs." }
    };
    render(<JobListPanel model={model} actions={callbacks} />);

    const button = screen.getByRole("button", { name: "Refresh jobs" });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("routes a continuation retry separately from refresh", () => {
    const callbacks = actions();
    const base = contentModel();
    const model: JobListPanelModel = {
      ...base,
      body: base.body.kind === "content" ? {
        ...base.body,
        failure: {
          message: "offline",
          command: "continue",
          label: "Retry loading more jobs"
        },
        continuation: null
      } : base.body
    };
    render(<JobListPanel model={model} actions={callbacks} />);

    fireEvent.click(screen.getByRole("button", {
      name: "Retry loading more jobs"
    }));
    expect(callbacks.onContinue).toHaveBeenCalledTimes(1);
    expect(callbacks.onRefresh).not.toHaveBeenCalled();
  });

  it("blocks continuation and its retry with the shared read admission", () => {
    const callbacks = actions();
    const base = contentModel();
    const blocked = {
      ...base,
      readBlocked: true
    } satisfies JobListPanelModel;
    const { rerender } = render(
      <JobListPanel model={blocked} actions={callbacks} />
    );

    const continuation = screen.getByRole("button", {
      name: "Load more jobs"
    });
    expect(continuation.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(continuation);

    rerender(<JobListPanel model={{
      ...blocked,
      body: blocked.body.kind === "content" ? {
        ...blocked.body,
        failure: {
          message: "offline",
          command: "continue",
          label: "Retry loading more jobs"
        },
        continuation: null
      } : blocked.body
    }} actions={callbacks} />);
    const retry = screen.getByRole("button", {
      name: "Retry loading more jobs"
    });
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(retry);
    expect(callbacks.onContinue).not.toHaveBeenCalled();
    expect(callbacks.onRefresh).not.toHaveBeenCalled();
  });

  it("renders detached Job facts and disables selection", () => {
    const callbacks = actions();
    const base = contentModel();
    const model: JobListPanelModel = {
      ...base,
      body: base.body.kind === "content"
        ? { ...base.body, selectionDisabled: true }
        : base.body
    };
    render(<JobListPanel model={model} actions={callbacks} />);

    expect(screen.getByText("Example Job")).toBeTruthy();
    expect(screen.getByText("Open")).toBeTruthy();
    expect(screen.getByRole("radio").hasAttribute("disabled")).toBe(true);
  });
});
