import { describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireJobDescription } from "../../../src/api/job-description";
import type { JobCreateScopeEditCandidate } from "../../../src/features/workspace/job-create-workflow";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import type { SelectedJob } from "../../../src/features/workspace/selected-job-state";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import type { WorkspaceContextTransitionPlan } from "../../../src/features/workspace/workspace-context-transition";
import {
  planAnalysisKindChange,
  planCredentialChange,
  planProjectChange
} from "../../../src/features/workspace/workspace-context-transition";
import { createWorkspaceContextTransitionExecutor, type WorkspaceContextTransitionExecutorPorts } from "../../../src/features/workspace/workspace-context-transition-executor";
import type { JobSnapshot } from "../../../src/api/job-snapshot";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";

const PROJECT_SCOPE = {
  apiOrigin: "https://api.example",
  credentialRevision: 1,
  principalRef: principalRef("principal:user:planner"),
  projectRef: projectRef("project:alpha")
};
const JOB_SCOPE: JobRequestScope = {
  apiOrigin: "https://api.example",
  credentialRevision: 1,
  principalRef: principalRef("principal:user:planner"),
  projectRef: PROJECT_SCOPE.projectRef,
  jobRef: requireJobRef("test job", "job:alpha")
};

const SNAPSHOT: JobSnapshot = {
  submitterRef: requirePrincipalRef("actor", principalRef("principal:user:planner")),
  analysisKindRef: analysisKindRef("nmr"),
  createdAt: "2026-08-04T00:00:00Z",
  description: requireJobDescription("job description", "Selected job description"),
  jobRef: JOB_SCOPE.jobRef,
  operationRef: requireOperationRef("operation", "operation:alpha"),
  projectRef: PROJECT_SCOPE.projectRef,
  requestFingerprint: requireSha256Fingerprint(
    "request fingerprint",
    `sha256:${"a".repeat(64)}`
  ),
  specificationFingerprint: requireSha256Fingerprint(
    "specification fingerprint",
    `sha256:${"b".repeat(64)}`
  ),
  state: "open"
};

const SELECTED_JOB: SelectedJob = Object.freeze({
  target: jobSelectionTarget(PROJECT_SCOPE, JOB_SCOPE.jobRef),
  snapshot: SNAPSHOT,
  observation: "current"
});

function makeJobCreateWorkflow(): JobCreateScopeEditCandidate {
  const identity = {
    identity: null,
    analysisKindRef: analysisKindRef("alpha"),
    description: "",
    specification: ""
  };
  return Object.freeze({
    tag: "editing",
    draft: Object.freeze(identity)
  });
}

describe("workspace context transition executor", () => {
  it("does nothing for empty no-op plans", () => {
    const plan: WorkspaceContextTransitionPlan = {
      transition: null,
      requestOwners: [],
      consequences: [],
      followUps: []
    };

    const ports = makePorts();
    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute(plan);

    expect(ports.cancelMany).not.toHaveBeenCalled();
    expect(ports.consequenceControllers.authenticationVerificationController.reset).not.toHaveBeenCalled();
    expect(ports.followUps.refreshAnalysisKinds).not.toHaveBeenCalled();
    expect(ports.createJobSubmissionIdentity).not.toHaveBeenCalled();
  });

  it("cancels owners before consequences", () => {
    const plan = planAnalysisKindChange({
      jobCreate: makeJobCreateWorkflow(),
      analysisKindRef: analysisKindRef("updated")
    });

    const order: string[] = [];
    const ports = makePorts({
      cancelMany: (owners) => {
        order.push(`cancel:${owners.join(",")}`);
      },
      consequenceControllers: {
        analysisProviderController: {
          reset: () => order.push("analysis-provider")
        },
        jobCreateController: {
          resetForContext: vi.fn(),
          ensureIdentity: vi.fn(),
          setAnalysisKind: (_candidate, _analysisKindRef, _createIdentity) => order.push("job-create")
        }
      }
    });

    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute(plan);

    expect(order).toEqual([
      "cancel:job-create,analysis-provider-list",
      "analysis-provider",
      "job-create"
    ]);
  });

  it("executes consequences-only plans with no request owners", () => {
    const nextAnalysisKind = analysisKindRef("updated");
    const workflow = makeJobCreateWorkflow();
    const plan: WorkspaceContextTransitionPlan = {
      transition: "analysis-kind-change",
      requestOwners: [],
      consequences: [
        { kind: "reset-analysis-provider-discovery" },
        { 
          kind: "set-job-create-analysis-kind",
          candidate: workflow,
          analysisKindRef: nextAnalysisKind
        }
      ],
      followUps: []
    };

    const setAnalysisKind = vi.fn(() => undefined);
    const ports = makePorts({
      consequenceControllers: {
        analysisProviderController: { reset: vi.fn(() => true) },
        jobCreateController: {
          setAnalysisKind,
          ensureIdentity: vi.fn(),
          resetForContext: vi.fn()
        }
      }
    });

    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute(plan);

    expect(ports.consequenceControllers.analysisProviderController.reset).toHaveBeenCalledOnce();
    expect(setAnalysisKind).toHaveBeenCalledOnce();
    expect(setAnalysisKind).toHaveBeenCalledWith(workflow, nextAnalysisKind, expect.any(Function));
    expect(ports.createJobSubmissionIdentity).not.toHaveBeenCalled();
    expect(ports.readCurrentJobScope).not.toHaveBeenCalled();
  });

  it("executes follow-up-only plans", () => {
    const candidate = SELECTED_JOB;
    const plan: WorkspaceContextTransitionPlan = {
      transition: "job-change",
      requestOwners: [],
      consequences: [],
      followUps: [{ kind: "read-selected-job-detail", candidate }]
    };

    const ports = makePorts();
    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute(plan);

    expect(ports.followUps.readSelectedJobDetails).toHaveBeenCalledOnce();
    expect(ports.followUps.readSelectedJobDetails).toHaveBeenCalledWith(candidate);
    expect(ports.readCurrentProjectScope).not.toHaveBeenCalled();
    expect(ports.readCurrentJobScope).not.toHaveBeenCalled();
  });

  it("runs follow-ups only after scope read and after consequences", () => {
    const plan = planProjectChange({
      selectionChanged: true,
      projectSelected: true,
      jobCreate: makeJobCreateWorkflow()
    });

    const ports = makePorts();
    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute(plan);

    expect(ports.readCurrentProjectScope).toHaveBeenCalledOnce();
    expect(ports.followUps.refreshAnalysisKinds).toHaveBeenCalledWith(PROJECT_SCOPE);
    expect(ports.followUps.refreshJobs).toHaveBeenCalledWith(PROJECT_SCOPE);
    expect(ports.readCurrentJobScope).toHaveBeenCalledTimes(2);
  });

  it("skips scope-requiring follow-ups when scope is missing", () => {
    const candidate = SELECTED_JOB;
    const plan: WorkspaceContextTransitionPlan = {
      transition: "job-change",
      requestOwners: [],
      consequences: [],
      followUps: [
        { kind: "refresh-selected-job-results" },
        { kind: "read-selected-job-detail", candidate }
      ]
    };

    const ports = makePorts({
      readCurrentProjectScope: vi.fn(() => undefined),
      readCurrentJobScope: vi.fn(() => undefined)
    });

    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute(plan);

    expect(ports.followUps.refreshSelectedJobResults).not.toHaveBeenCalled();
    expect(ports.followUps.readSelectedJobDetails).toHaveBeenCalledWith(candidate);
  });

  it("retains exact Job-create candidate for set-analysis-kind", () => {
    const nextAnalysisKind = analysisKindRef("updated");
    const workflow = makeJobCreateWorkflow();
    const setAnalysisKind = vi.fn(() => undefined);
    const plan = planAnalysisKindChange({
      jobCreate: workflow,
      analysisKindRef: nextAnalysisKind
    });

    const ports = makePorts({
      consequenceControllers: {
        jobCreateController: {
          setAnalysisKind,
          ensureIdentity: vi.fn(),
          resetForContext: vi.fn()
        }
      }
    });

    createWorkspaceContextTransitionExecutor(ports).execute(plan);

    expect(setAnalysisKind).toHaveBeenCalledOnce();
    expect(setAnalysisKind).toHaveBeenCalledWith(
      workflow,
      nextAnalysisKind,
      expect.any(Function)
    );
  });

  it("retains exact selected-job read candidate", () => {
    const candidate = SELECTED_JOB;
    const plan: WorkspaceContextTransitionPlan = {
      transition: "job-change",
      requestOwners: [],
      consequences: [],
      followUps: [{ kind: "read-selected-job-detail", candidate }]
    };

    const ports = makePorts();
    createWorkspaceContextTransitionExecutor(ports).execute(plan);

    expect(ports.followUps.readSelectedJobDetails).toHaveBeenCalledWith(candidate);
  });

  it("retains exact Job-create state for ensure-identity", () => {
    const workflow = makeJobCreateWorkflow();
    const ensureIdentity = vi.fn();
    const plan = planCredentialChange(true);

    const ports = makePorts({
      readCurrentJobCreateWorkflow: vi.fn(() => workflow),
      consequenceControllers: {
        jobCreateController: {
          ensureIdentity,
          setAnalysisKind: vi.fn(),
          resetForContext: vi.fn()
        }
      }
    });

    createWorkspaceContextTransitionExecutor(ports).execute(plan);

    expect(ensureIdentity).toHaveBeenCalledWith(workflow, expect.any(Function));
  });

  it("rejects a forged no-op plan before executing effects", () => {
    const plan = {
      transition: null,
      requestOwners: [],
      consequences: [{ kind: "reset-analysis-results" }],
      followUps: [{ kind: "refresh-selected-job-results" }]
    } as unknown as WorkspaceContextTransitionPlan;
    const ports = makePorts();
    expect(() => createWorkspaceContextTransitionExecutor(ports).execute(plan)).toThrow(
      "the no-op transition cannot carry effects"
    );

    expect(ports.consequenceControllers.analysisResultController.reset).not.toHaveBeenCalled();
    expect(ports.followUps.refreshSelectedJobResults).not.toHaveBeenCalled();
    expect(ports.cancelMany).not.toHaveBeenCalled();
    expect(ports.readCurrentJobScope).not.toHaveBeenCalled();
  });

  it("rejects a forged effect-free active plan before executing effects", () => {
    const plan = {
      transition: "job-change",
      requestOwners: [],
      consequences: [],
      followUps: []
    } as unknown as WorkspaceContextTransitionPlan;
    const ports = makePorts();

    expect(() => createWorkspaceContextTransitionExecutor(ports).execute(plan)).toThrow(
      "an active transition must carry an effect"
    );
    expect(ports.cancelMany).not.toHaveBeenCalled();
    expect(ports.readCurrentProjectScope).not.toHaveBeenCalled();
    expect(ports.readCurrentJobScope).not.toHaveBeenCalled();
    expect(ports.createJobSubmissionIdentity).not.toHaveBeenCalled();
  });
});

type MakePortsOverrides = Readonly<{
  cancelMany?: WorkspaceContextTransitionExecutorPorts["cancelMany"];
  readCurrentProjectScope?: WorkspaceContextTransitionExecutorPorts["readCurrentProjectScope"];
  readCurrentJobScope?: WorkspaceContextTransitionExecutorPorts["readCurrentJobScope"];
  readCurrentJobCreateWorkflow?: WorkspaceContextTransitionExecutorPorts["readCurrentJobCreateWorkflow"];
  createJobSubmissionIdentity?: WorkspaceContextTransitionExecutorPorts["createJobSubmissionIdentity"];
  consequenceControllers?: Partial<WorkspaceContextTransitionExecutorPorts["consequenceControllers"]>;
  followUps?: Partial<WorkspaceContextTransitionExecutorPorts["followUps"]>;
}>;

function makePorts(overrides: MakePortsOverrides = {}): WorkspaceContextTransitionExecutorPorts {
  const createIdentity = vi.fn(() => ({
    jobRef: requireJobRef("test job", "job:test"),
    operationRef: requireOperationRef("test operation", "operation:test")
  }));
  const consequenceControllerDefaults: WorkspaceContextTransitionExecutorPorts["consequenceControllers"] = {
    authenticationVerificationController: { reset: vi.fn() },
    projectDirectoryController: { reset: vi.fn() },
    analysisKindController: { reset: vi.fn() },
    analysisProviderController: { reset: vi.fn() },
    jobDirectoryController: { reset: vi.fn() },
    jobProviderSelectionController: { resetForContext: vi.fn() },
    jobDescriptionUpdateController: {
      resetForContext: vi.fn(),
      clearResolvedFeedback: vi.fn()
    },
    analysisResultController: { reset: vi.fn() },
    executionAttemptController: { reset: vi.fn() },
    jobCancellationController: {
      resetForContext: vi.fn(),
      clearFeedbackOutsideScope: vi.fn()
    },
    jobDeletionController: {
      resetForContext: vi.fn(),
      clearFeedbackOutsideScope: vi.fn()
    },
    jobCreateController: {
      setAnalysisKind: vi.fn(),
      ensureIdentity: vi.fn(),
      resetForContext: vi.fn()
    }
  };
  const followUpDefaults: WorkspaceContextTransitionExecutorPorts["followUps"] = {
    refreshAnalysisKinds: vi.fn(),
    refreshJobs: vi.fn(),
    readSelectedJobDetails: vi.fn(),
    refreshSelectedJobResults: vi.fn()
  };

  return {
    cancelMany: overrides.cancelMany ?? vi.fn(),
    readCurrentProjectScope: overrides.readCurrentProjectScope ?? vi.fn(() => PROJECT_SCOPE),
    readCurrentJobScope: overrides.readCurrentJobScope ?? vi.fn(() => JOB_SCOPE),
    readCurrentJobCreateWorkflow: overrides.readCurrentJobCreateWorkflow ?? vi.fn(() => makeJobCreateWorkflow()),
    createJobSubmissionIdentity: overrides.createJobSubmissionIdentity ?? createIdentity,
    consequenceControllers: {
      ...consequenceControllerDefaults,
      ...overrides.consequenceControllers
    },
    followUps: {
      ...followUpDefaults,
      ...overrides.followUps
    }
  };
}
