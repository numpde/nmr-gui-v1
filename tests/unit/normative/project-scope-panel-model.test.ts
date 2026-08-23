import { describe, expect, it } from "vitest";

import type { AnalysisKindDiscoveryState } from "../../../src/features/workspace/analysis-kind-discovery-state";
import type { CredentialRequestScope } from "../../../src/features/workspace/credential-request-scope";
import type { ProjectDiscoveryState } from "../../../src/features/workspace/project-discovery-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import {
  projectScopePanelModel,
  type ProjectScopePanelModelInput
} from "../../../src/features/workspace/project-scope-panel-model";
import {
  analysisKindRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";
import {
  testAnalysisKindListCursor,
  testProjectListCursor
} from "../helpers/list-cursor-token";

const PROJECT_SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: principalRef("principal:owner")
} satisfies CredentialRequestScope;
const ALPHA = projectRef("project:alpha");
const BETA = projectRef("project:beta");
const KIND = analysisKindRef("predict");
const OTHER_KIND = analysisKindRef("other");
const KIND_SCOPE = {
  ...PROJECT_SCOPE,
  projectRef: ALPHA
} satisfies ProjectRequestScope;
const PROJECT_CURSOR = testProjectListCursor("page_two");
const KIND_CURSOR = testAnalysisKindListCursor("page_two");

function input(
  overrides: Partial<ProjectScopePanelModelInput> = {}
): ProjectScopePanelModelInput {
  return {
    projectDiscovery: { status: "idle" },
    analysisKindDiscovery: { status: "idle" },
    selectedProjectRef: null,
    selectedAnalysisKindRef: null,
    projectSelectionLocked: false,
    analysisKindSelectionDisabled: false,
    analysisKindReadDisabled: false,
    frozenRecoveryProjectRef: null,
    ...overrides
  };
}

function projectSuccess(
  projects = [{ projectRef: ALPHA, description: "Alpha" }],
  nextCursor: typeof PROJECT_CURSOR | null = null
): ProjectDiscoveryState {
  return {
    status: "success",
    ...PROJECT_SCOPE,
    httpStatus: 200,
    projects,
    cursorHistory: [],
    nextCursor
  };
}

function kindSuccess(
  analysisKinds = [{ analysisKindRef: KIND, name: "Prediction" }],
  nextCursor: typeof KIND_CURSOR | null = null
): AnalysisKindDiscoveryState {
  return {
    status: "success",
    ...KIND_SCOPE,
    httpStatus: 200,
    analysisKinds,
    cursorHistory: [],
    nextCursor
  };
}

describe("projectScopePanelModel", () => {
  it("projects frozen recovery without directory authority", () => {
    expect(projectScopePanelModel(input({
      frozenRecoveryProjectRef: ALPHA
    }))).toEqual({
      mode: "frozen-recovery",
      projectRef: ALPHA
    });
  });

  it("projects initial, loading, empty, and failure-only Project states", () => {
    expect(projectScopePanelModel(input())).toMatchObject({
      mode: "interactive",
      projects: {
        kind: "idle",
        action: { state: "ready" }
      },
      analysisKinds: null
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: {
        status: "running",
        ...PROJECT_SCOPE,
        projects: [],
        cursorHistory: []
      }
    }))).toMatchObject({
      projects: {
        kind: "loading",
        message: "Loading projects.",
        action: { state: "busy" }
      }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: projectSuccess([])
    }))).toMatchObject({
      projects: {
        kind: "empty",
        message: "No projects are available for this credential."
      }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: {
        status: "problem",
        ...PROJECT_SCOPE,
        httpStatus: 503,
        title: "Unavailable",
        projects: [],
        cursorHistory: []
      }
    }))).toMatchObject({
      projects: {
        kind: "failure",
        message: "Project discovery failed (503): Unavailable"
      }
    });
  });

  it("preserves Project options through refresh, continuation, and retained failure", () => {
    const retained = [{ projectRef: ALPHA, description: "Alpha" }];
    expect(projectScopePanelModel(input({
      projectDiscovery: {
        status: "running",
        ...PROJECT_SCOPE,
        projects: retained,
        cursorHistory: [PROJECT_CURSOR],
        loadingCursor: PROJECT_CURSOR
      },
      selectedProjectRef: ALPHA,
      projectSelectionLocked: true
    }))).toMatchObject({
      projects: {
        kind: "populated",
        options: [{ projectRef: ALPHA, label: ALPHA }],
        selectionDisabled: true,
        continuation: { state: "busy" }
      }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: {
        status: "network-error",
        ...PROJECT_SCOPE,
        message: "Offline",
        projects: retained,
        cursorHistory: [],
        retryCursor: PROJECT_CURSOR
      },
      selectedProjectRef: ALPHA
    }))).toMatchObject({
      projects: {
        kind: "populated",
        retainedFailure: {
          message: "Offline",
          retry: { state: "ready" }
        },
        continuation: { state: "ready" }
      }
    });
  });

  it("retains synthetic selected options only while directories are incomplete", () => {
    const model = projectScopePanelModel(input({
      projectDiscovery: projectSuccess([
        { projectRef: ALPHA, description: "Alpha" }
      ], PROJECT_CURSOR),
      selectedProjectRef: BETA,
      analysisKindDiscovery: kindSuccess([
        { analysisKindRef: KIND, name: "Prediction" }
      ], KIND_CURSOR),
      selectedAnalysisKindRef: OTHER_KIND
    }));
    expect(model).toMatchObject({
      mode: "interactive",
      projects: {
        options: [
          { projectRef: ALPHA, label: ALPHA },
          { projectRef: BETA, label: BETA }
        ]
      },
      analysisKinds: {
        kind: "populated",
        options: [
          { analysisKindRef: KIND, label: `Prediction (${KIND})` },
          { analysisKindRef: OTHER_KIND, label: `${OTHER_KIND} (${OTHER_KIND})` }
        ]
      }
    });
  });

  it("projects AnalysisKind lifecycle, retry, continuation, and locks", () => {
    expect(projectScopePanelModel(input({
      projectDiscovery: projectSuccess(),
      selectedProjectRef: ALPHA
    }))).toMatchObject({
      analysisKinds: { kind: "idle", actionDisabled: false }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: projectSuccess(),
      selectedProjectRef: ALPHA,
      analysisKindDiscovery: {
        status: "running",
        ...KIND_SCOPE,
        analysisKinds: [],
        cursorHistory: []
      }
    }))).toMatchObject({
      analysisKinds: { kind: "loading", message: "Loading analysis kinds." }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: projectSuccess(),
      selectedProjectRef: ALPHA,
      analysisKindDiscovery: kindSuccess([]),
      analysisKindReadDisabled: true
    }))).toMatchObject({
      analysisKinds: {
        kind: "empty",
        message: "No analysis kinds are available for this project.",
        actionDisabled: true
      }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: projectSuccess(),
      selectedProjectRef: ALPHA,
      analysisKindDiscovery: {
        status: "network-error",
        ...KIND_SCOPE,
        message: "Offline",
        analysisKinds: [{ analysisKindRef: KIND, name: "Prediction" }],
        cursorHistory: []
      },
      analysisKindSelectionDisabled: false,
      analysisKindReadDisabled: true
    }))).toMatchObject({
      analysisKinds: {
        kind: "populated",
        selectionDisabled: false,
        retainedFailure: { retryState: "disabled" }
      }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: projectSuccess(),
      selectedProjectRef: ALPHA,
      analysisKindDiscovery: {
        status: "response-too-large",
        ...KIND_SCOPE,
        httpStatus: 413,
        message: "Too large",
        analysisKinds: [],
        cursorHistory: []
      }
    }))).toMatchObject({
      analysisKinds: {
        kind: "failure",
        message: "Too large (413)"
      }
    });
    expect(projectScopePanelModel(input({
      projectDiscovery: projectSuccess(),
      selectedProjectRef: ALPHA,
      analysisKindDiscovery: {
        status: "network-error",
        ...KIND_SCOPE,
        message: "Offline",
        analysisKinds: [{ analysisKindRef: KIND, name: "Prediction" }],
        cursorHistory: [],
        retryCursor: KIND_CURSOR
      }
    }))).toMatchObject({
      analysisKinds: {
        kind: "populated",
        retainedFailure: {
          message: "Offline",
          retryAction: "continue",
          retryState: "ready"
        },
        continuation: { state: "ready" }
      }
    });
  });

  it("returns a deeply detached frozen graph without authority-shaped keys", () => {
    const projectItem = { projectRef: ALPHA, description: "Alpha" };
    const kindItem = { analysisKindRef: KIND, name: "Prediction" };
    const projectItems = [projectItem];
    const kindItems = [kindItem];
    const projectDiscovery = projectSuccess(projectItems, PROJECT_CURSOR);
    const analysisKindDiscovery = kindSuccess(kindItems, KIND_CURSOR);
    const sourceObjects = new Set<object>([
      projectDiscovery,
      projectItems,
      projectItem,
      analysisKindDiscovery,
      kindItems,
      kindItem
    ]);
    const model = projectScopePanelModel(input({
      projectDiscovery,
      analysisKindDiscovery,
      selectedProjectRef: ALPHA,
      selectedAnalysisKindRef: KIND
    }));
    const forbidden = new Set([
      "scope",
      "target",
      "cursor",
      "cursorHistory",
      "loadingCursor",
      "nextCursor",
      "apiOrigin",
      "credentialRevision",
      "principalRef"
    ]);
    const visit = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      expect(sourceObjects.has(value)).toBe(false);
      expect(Object.isFrozen(value)).toBe(true);
      for (const [key, nested] of Object.entries(value)) {
        expect(forbidden.has(key)).toBe(false);
        visit(nested);
      }
    };
    visit(model);
  });
});
