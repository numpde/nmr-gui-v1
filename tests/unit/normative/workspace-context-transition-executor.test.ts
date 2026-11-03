import { createUploadDescriptionController } from "../../../src/features/workspace/upload-description-controller";
import { createUploadDeletionController } from "../../../src/features/workspace/upload-deletion-controller";
import type { UploadMetadata, UploadRef } from "../../../src/api/upload-metadata";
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
  planAnalysisProviderContextChange,
  planCredentialChange
} from "../../../src/features/workspace/workspace-context-transition";
import { createWorkspaceContextTransitionExecutor, type WorkspaceContextTransitionExecutorPorts } from "../../../src/features/workspace/workspace-context-transition-executor";
import type { JobSnapshot } from "../../../src/api/job-snapshot";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import { createAutomaticEffectChain } from "../../../src/features/workspace/automatic-effect-chain";
import { createJobCreateController } from "../../../src/features/workspace/job-create-controller";
import { jobCreateSelectionAuthority } from "../../../src/features/workspace/job-create-workflow";
import { createApiClient } from "../../../src/api/client";
import { prepareJobCreateAttempt } from "../../../src/features/workspace/job-create-request-preparation";
import { testJobSpecification } from "../helpers/job-specification";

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
    analysisKindSelection: { ref: analysisKindRef("alpha") },
    description: "",
    specification: ""
  };
  return Object.freeze({
    tag: "editing",
    draft: Object.freeze(identity)
  });
}

describe("workspace context transition executor", () => {
  it("does not reset providers for a derived draft superseded during cancellation", () => {
    const controller = createJobCreateController({ workflow: makeJobCreateWorkflow() });
    const selection = jobCreateSelectionAuthority(controller.read().workflow);
    const ports = makePorts({ readCurrentJobCreateWorkflow: () => controller.read().workflow,
      cancelMany: vi.fn(() => {
        const current = controller.read().workflow;
        if (current.tag !== "editing") throw new Error("Expected editing state.");
        controller.setAnalysisKind(current, analysisKindRef("newest"), () => ({ operationRef: requireOperationRef("operation", "operation:test") }));
      }) });

    createWorkspaceContextTransitionExecutor(ports).executeAnalysisProvider(planAnalysisProviderContextChange(analysisKindRef("alpha")), selection);

    expect(ports.consequenceControllers.analysisProviderController.reset).not.toHaveBeenCalled();
    expect(ports.followUps.refreshSelectedAnalysisProviders).not.toHaveBeenCalled();
  });

  it("stops an older kind transition when cancellation changes the selected kind", () => {
    const controller = createJobCreateController({ workflow: makeJobCreateWorkflow() });
    const original = controller.read().workflow;
    const plan = planAnalysisKindChange({ jobCreate: original, analysisKindRef: analysisKindRef("first") });
    const defaults = makePorts();
    const ports = makePorts({
      readCurrentJobCreateWorkflow: () => controller.read().workflow,
      cancelMany: vi.fn(() => {
        const current = controller.read().workflow;
        if (current.tag !== "editing") throw new Error("Expected editing state.");
        const newer = controller.setAnalysisKind(current, analysisKindRef("newest"), () => ({ operationRef: requireOperationRef("operation", "operation:test") }))!;
        controller.setAnalysisKind(newer, analysisKindRef("alpha"), () => ({ operationRef: requireOperationRef("operation", "operation:test") }));
      }),
      consequenceControllers: { jobCreateController: { ...defaults.consequenceControllers.jobCreateController, setAnalysisKind: controller.setAnalysisKind } }
    });

    createWorkspaceContextTransitionExecutor(ports).executeAnalysisKind(plan);

    expect(ports.consequenceControllers.analysisProviderController.reset).not.toHaveBeenCalled();
    expect(ports.followUps.refreshSelectedAnalysisProviders).not.toHaveBeenCalled();
  });

  it("stops a kind transition when cancellation begins a submission with the same kind", () => {
    const base = makeJobCreateWorkflow();
    if (base.tag !== "editing") throw new Error("Expected editing state.");
    const controller = createJobCreateController({ workflow: { ...base, draft: { ...base.draft,
      identity: { operationRef: requireOperationRef("operation", "operation:test") },
      description: "Description", specification: "1H NMR" } } });
    const editing = controller.read().workflow;
    if (editing.tag !== "editing") throw new Error("Expected editing state.");
    const prepared = prepareJobCreateAttempt({ actorRef: PROJECT_SCOPE.principalRef, projectRef: PROJECT_SCOPE.projectRef,
      apiClient: createApiClient({ nmrApiOrigin: PROJECT_SCOPE.apiOrigin }), draft: editing.draft });
    const plan = planAnalysisKindChange({ jobCreate: editing, analysisKindRef: analysisKindRef("first") });
    const defaults = makePorts();
    const ports = makePorts({ readCurrentJobCreateWorkflow: () => controller.read().workflow,
      cancelMany: vi.fn(() => { controller.beginSigning(editing, prepared); }),
      consequenceControllers: { jobCreateController: { ...defaults.consequenceControllers.jobCreateController, setAnalysisKind: controller.setAnalysisKind } } });

    createWorkspaceContextTransitionExecutor(ports).executeAnalysisKind(plan);

    expect(controller.read().workflow.tag).toBe("signing");
    expect(ports.consequenceControllers.analysisProviderController.reset).not.toHaveBeenCalled();
    expect(ports.followUps.refreshSelectedAnalysisProviders).not.toHaveBeenCalled();
  });

  it("preserves a text edit made during provider reset and refreshes the selected kind", () => {
    const controller = createJobCreateController({ workflow: makeJobCreateWorkflow() });
    const plan = planAnalysisKindChange({ jobCreate: controller.read().workflow, analysisKindRef: analysisKindRef("first") });
    const defaults = makePorts();
    const ports = makePorts({
      readCurrentJobCreateWorkflow: () => controller.read().workflow,
      consequenceControllers: {
        analysisProviderController: { reset: vi.fn(() => {
          const current = controller.read().workflow;
          if (current.tag !== "editing") throw new Error("Expected editing state.");
          controller.editUserDraft(current, { description: "Keep this edit" }, () => ({ operationRef: requireOperationRef("operation", "operation:test") }));
        }) },
        jobCreateController: { ...defaults.consequenceControllers.jobCreateController, setAnalysisKind: controller.setAnalysisKind }
      }
    });

    createWorkspaceContextTransitionExecutor(ports).executeAnalysisKind(plan);

    expect(controller.read().workflow).toMatchObject({ tag: "editing", draft: { description: "Keep this edit", analysisKindSelection: { ref: "first" } } });
    expect(ports.followUps.refreshSelectedAnalysisProviders).toHaveBeenCalledOnce();
  });

  it("preserves a text edit from a rejected submission during provider reset", () => {
    const controller = createJobCreateController({ workflow: {
      tag: "rejected", rejection: { httpStatus: 400, title: "Rejected" },
      attempt: { actorRef: PROJECT_SCOPE.principalRef, projectRef: PROJECT_SCOPE.projectRef, analysisKindSelection: { ref: analysisKindRef("alpha") },
        draft: { identity: { operationRef: requireOperationRef("operation", "operation:test") },
          analysisKindRef: analysisKindRef("alpha"), description: requireJobDescription("description", "Original"),
          specification: testJobSpecification("1H NMR") }, body: "{}", url: "https://api.example/v1/jobs" }
    } });
    const plan = planAnalysisKindChange({ jobCreate: controller.read().workflow, analysisKindRef: analysisKindRef("first") });
    const defaults = makePorts();
    const ports = makePorts({ readCurrentJobCreateWorkflow: () => controller.read().workflow,
      consequenceControllers: {
        analysisProviderController: { reset: vi.fn(() => {
          const current = controller.read().workflow;
          if (current.tag !== "rejected") throw new Error("Expected rejected state.");
          controller.editUserDraft(current, { description: "Keep this edit" }, () => ({ operationRef: requireOperationRef("operation", "operation:next") }));
        }) },
        jobCreateController: { ...defaults.consequenceControllers.jobCreateController, setAnalysisKind: controller.setAnalysisKind }
      } });

    createWorkspaceContextTransitionExecutor(ports).executeAnalysisKind(plan);

    expect(controller.read().workflow).toMatchObject({ tag: "editing", draft: { description: "Keep this edit", analysisKindSelection: { ref: "first" } } });
    expect(ports.followUps.refreshSelectedAnalysisProviders).toHaveBeenCalledOnce();
  });

  it("does not refresh providers for a kind superseded during its publication", () => {
    const controller = createJobCreateController({ workflow: makeJobCreateWorkflow() });
    const plan = planAnalysisKindChange({ jobCreate: controller.read().workflow, analysisKindRef: analysisKindRef("first") });
    let replaced = false;
    controller.subscribe(() => {
      const current = controller.read().workflow;
      if (!replaced && current.tag === "editing" && current.draft.analysisKindSelection.ref === "first") {
        replaced = true;
        const newer = controller.setAnalysisKind(current, analysisKindRef("newest"), () => ({ operationRef: requireOperationRef("operation", "operation:test") }))!;
        controller.setAnalysisKind(newer, analysisKindRef("first"), () => ({ operationRef: requireOperationRef("operation", "operation:test") }));
      }
    });
    const defaults = makePorts();
    const ports = makePorts({ readCurrentJobCreateWorkflow: () => controller.read().workflow,
      consequenceControllers: { jobCreateController: { ...defaults.consequenceControllers.jobCreateController, setAnalysisKind: controller.setAnalysisKind } } });

    createWorkspaceContextTransitionExecutor(ports).executeAnalysisKind(plan);

    expect(ports.followUps.refreshSelectedAnalysisProviders).not.toHaveBeenCalled();
    expect(controller.read().workflow).toMatchObject({ draft: { analysisKindSelection: { ref: "first" } } });
  });

  it("refreshes providers after a text edit during kind publication", () => {
    const controller = createJobCreateController({ workflow: makeJobCreateWorkflow() });
    const plan = planAnalysisKindChange({ jobCreate: controller.read().workflow, analysisKindRef: analysisKindRef("first") });
    let edited = false;
    controller.subscribe(() => {
      const current = controller.read().workflow;
      if (!edited && current.tag === "editing" && current.draft.analysisKindSelection.ref === "first") {
        edited = true;
        controller.editUserDraft(current, { description: "Keep this edit" }, () => ({ operationRef: requireOperationRef("operation", "operation:test") }));
      }
    });
    const defaults = makePorts();
    const ports = makePorts({ readCurrentJobCreateWorkflow: () => controller.read().workflow,
      consequenceControllers: { jobCreateController: { ...defaults.consequenceControllers.jobCreateController, setAnalysisKind: controller.setAnalysisKind } } });

    createWorkspaceContextTransitionExecutor(ports).executeAnalysisKind(plan);

    expect(controller.read().workflow).toMatchObject({ draft: { description: "Keep this edit", analysisKindSelection: { ref: "first" } } });
    expect(ports.followUps.refreshSelectedAnalysisProviders).toHaveBeenCalledOnce();
  });

  it("stops an old transition if cancellation changes the Project synchronously", () => {
    let scope = PROJECT_SCOPE;
    const chain = createAutomaticEffectChain({ scope: PROJECT_SCOPE, readScope: () => scope, now: () => 0, reportBlocked: vi.fn() });
    const ports = makePorts({ cancelMany: vi.fn(() => { scope = { ...PROJECT_SCOPE, projectRef: projectRef("project:other") }; }) });
    createWorkspaceContextTransitionExecutor(ports).execute({
      requestOwners: ["job-read"], consequences: [{ kind: "reset-analysis-results" }], followUps: [{ kind: "refresh-jobs" }]
    }, chain);
    expect(ports.consequenceControllers.analysisResultController.reset).not.toHaveBeenCalled();
    expect(ports.followUps.refreshJobs).not.toHaveBeenCalled();
  });

  it("passes the causal chain to the Job-list follow-up after context resets", () => {
    const chain = createAutomaticEffectChain({ scope: PROJECT_SCOPE, readScope: () => PROJECT_SCOPE, now: () => 0, reportBlocked: vi.fn() });
    const ports = makePorts();
    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute({
      requestOwners: ["job-read"], consequences: [{ kind: "reset-analysis-results" }], followUps: [{ kind: "refresh-jobs" }]
    }, chain);
    expect(ports.cancelMany).toHaveBeenCalledOnce();
    expect(ports.consequenceControllers.analysisResultController.reset).toHaveBeenCalledOnce();
    expect(ports.followUps.refreshJobs).toHaveBeenCalledWith(chain);
  });

  it("does not start later Project follow-ups after an earlier follow-up changes scope", () => {
    let scope = PROJECT_SCOPE;
    const chain = createAutomaticEffectChain({ scope: PROJECT_SCOPE, readScope: () => scope, now: () => 0, reportBlocked: vi.fn() });
    const ports = makePorts({ followUps: {
      ...makePorts().followUps,
      refreshUploads: vi.fn(() => { scope = { ...PROJECT_SCOPE, projectRef: projectRef("project:other") }; })
    } });

    createWorkspaceContextTransitionExecutor(ports).execute({ requestOwners: [], consequences: [],
      followUps: [{ kind: "refresh-uploads" }, { kind: "refresh-jobs" }] }, chain);

    expect(ports.followUps.refreshUploads).toHaveBeenCalledOnce();
    expect(ports.followUps.refreshJobs).not.toHaveBeenCalled();
  });

  it("does nothing for empty no-op plans", () => {
    const plan: WorkspaceContextTransitionPlan = {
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
          setAnalysisKind: (_candidate, _analysisKindRef, _createIdentity) => { order.push("job-create"); return undefined; }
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
      requestOwners: [],
      consequences: [],
      followUps: [{ kind: "load-selected-job", candidate }]
    };

    const ports = makePorts();
    const executor = createWorkspaceContextTransitionExecutor(ports);
    executor.execute(plan);

    expect(ports.followUps.loadSelectedJob).toHaveBeenCalledOnce();
    expect(ports.followUps.loadSelectedJob).toHaveBeenCalledWith(candidate, undefined);
    expect(ports.readCurrentJobScope).not.toHaveBeenCalled();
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

});

type MakePortsOverrides = Readonly<{
  cancelMany?: WorkspaceContextTransitionExecutorPorts["cancelMany"];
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
    jobUploadSetController: { resetForContext: vi.fn() },
    uploadTransferController: { read: () => ({ status: "idle" }), interrupt: vi.fn() },
    uploadDeletionController: { interrupt: vi.fn() },
    uploadDescriptionController: { read: () => ({ status: "idle" }), resetForContext: vi.fn() },
    uploadDownloadController: { interrupt: vi.fn() },
    projectUsageController: { reset: vi.fn() },
    selectedUploadController: { reset: vi.fn() },
    uploadDirectoryController: { reset: vi.fn() },
    authenticationVerificationController: { reset: vi.fn() },
    projectDirectoryController: { reset: vi.fn() },
    analysisKindController: { reset: vi.fn() },
    analysisProviderController: { reset: vi.fn() },
    jobDirectoryController: { reset: vi.fn() },
    jobProviderSelectionController: { resetForContext: vi.fn() },
    jobDescriptionUpdateController: {
      read: () => ({ status: "idle" }),
      resetForContext: vi.fn(),
      clearResolvedFeedback: vi.fn()
    },
    jobStateUpdateController: { resetForContext: vi.fn() },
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
    refreshUploads: vi.fn(),
    refreshAnalysisKinds: vi.fn(),
    refreshJobs: vi.fn(),
    refreshSelectedAnalysisProviders: vi.fn(),
    loadSelectedJob: vi.fn()
  };

  return {
    reportIssue: vi.fn(),
    cancelMany: overrides.cancelMany ?? vi.fn(),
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


it.each(["preparing", "running"] as const)("reports context interruption only after description handoff: %s", phase => {
  const controller = createUploadDescriptionController();
  const upload = { uploadRef: `upload:sha256:${"a".repeat(64)}` as UploadRef, description: "Original" } as UploadMetadata;
  const target = { scope: PROJECT_SCOPE, uploadRef: upload.uploadRef };
  const attempt = controller.begin(target, upload, "Attempted")!;
  if (phase === "running") controller.handoff(attempt);
  const ports = makePorts({ consequenceControllers: { uploadDescriptionController: controller } });
  const executor = createWorkspaceContextTransitionExecutor(ports);
  const plan: WorkspaceContextTransitionPlan = { requestOwners: ["upload-description"],
    consequences: [{ kind: "reset-upload-description" }], followUps: [] };
  executor.execute(plan);
  executor.execute(plan);
  if (phase === "preparing") expect(ports.reportIssue).not.toHaveBeenCalled();
  else expect(ports.reportIssue).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(`Upload ${target.uploadRef}:`));
});

it("reports an interrupted deletion once using its original target", () => {
  const controller = createUploadDeletionController();
  const upload = { uploadRef: `upload:sha256:${"a".repeat(64)}` as UploadRef } as UploadMetadata;
  controller.handoff(controller.begin({ scope: PROJECT_SCOPE, upload })!);
  const ports = makePorts({ consequenceControllers: { uploadDeletionController: controller },
    readCurrentJobScope: () => ({ ...JOB_SCOPE, projectRef: projectRef("project:other") }) });
  const executor = createWorkspaceContextTransitionExecutor(ports);
  const plan: WorkspaceContextTransitionPlan = { requestOwners: ["upload-deletion"],
    consequences: [{ kind: "interrupt-upload-deletion" }], followUps: [] };
  executor.execute(plan);
  executor.execute(plan);
  expect(ports.reportIssue).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(`Upload ${upload.uploadRef}:`));
});
