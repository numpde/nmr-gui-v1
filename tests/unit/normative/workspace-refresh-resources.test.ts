import { afterEach, expect, it, vi } from "vitest";
import { createWorkspaceRefreshResources } from "../../../src/features/workspace/workspace-refresh-resources";
import { createPublishedStateController } from "../../../src/ui/published-state-controller";
import { createCredentialSessionController } from "../../../src/features/workspace/credential-session-controller";
import { createProjectUsageController } from "../../../src/features/workspace/project-usage-controller";
import { createProjectDirectoryController } from "../../../src/features/workspace/project-directory-controller";
import { createAnalysisKindController } from "../../../src/features/workspace/analysis-kind-controller";
import { createAnalysisProviderController } from "../../../src/features/workspace/analysis-provider-controller";
import { createUploadDirectoryController } from "../../../src/features/workspace/upload-directory-controller";
import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import { createJobDirectoryController } from "../../../src/features/workspace/job-directory-controller";
import { createJobProviderSelectionController } from "../../../src/features/workspace/job-provider-selection-controller";
import { createJobDeletionController } from "../../../src/features/workspace/job-deletion-controller";
import { createExecutionAttemptController } from "../../../src/features/workspace/execution-attempt-controller";
import { createAnalysisResultController } from "../../../src/features/workspace/analysis-result-controller";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { PROJECT_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/project-list";
import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/job-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { executionAttemptRef, providerRef } from "../helpers/public-api-refs";
import type { UploadMetadata, UploadRef } from "../../../src/api/upload-metadata";
import { testJobListCursor } from "../helpers/list-cursor-token";

const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:owner"), projectRef: projectRef("project:one") };
const jobRef = requireJobRef("fixture", "job:one");
const sessions: Array<{ dispose(): void }> = [];
afterEach(() => { sessions.forEach(session => session.dispose()); sessions.length = 0; });
function setup(jobs = createJobDirectoryController()) {
  const controllers = {
    credential: createCredentialSessionController(), analysisSelection: createPublishedStateController(analysisKindRef("kind_a")),
    projects: createProjectDirectoryController(), projectUsage: createProjectUsageController(), kinds: createAnalysisKindController(), providers: createAnalysisProviderController(),
    uploads: createUploadDirectoryController(), uploadDetails: createSelectedUploadController(), jobs,
    jobDeletion: createJobDeletionController(), providerSelection: createJobProviderSelectionController(),
    attempts: createExecutionAttemptController(), results: createAnalysisResultController()
  };
  const refresh = vi.fn();
  const resources = createWorkspaceRefreshResources({ controllers,
    scope: { credential: () => scope, project: () => scope, job: () => ({ ...scope, jobRef }),
      provider: () => ({ ...scope, analysisKindRef: controllers.analysisSelection.read() }) },
    refresh: { projects: refresh, kinds: refresh, providers: refresh, uploads: refresh,
      uploadDetails: refresh, jobs: refresh, jobDetails: refresh, providerSelection: refresh, attempts: refresh, results: refresh }
  });
  sessions.push(...Object.values(resources));
  return { controllers, resources };
}
it("stops on accepted controller data from a different producer, while ignoring read-start publication", () => {
  const { controllers, resources } = setup();
  resources.projects.refresh(); resources.projects.watch();
  const attempt = controllers.projects.beginRead(scope, refreshTarget(scope))!;
  expect(resources.projects.read().status).toBe("watching");
  controllers.projects.completeRead(attempt, { status: "success", httpStatus: 200,
    response: { schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
      projects: [{ projectRef: scope.projectRef, description: "New project" }], nextCursor: null }
  }, { allowAutomaticSelectionChange: false });
  expect(resources.projects.read().status).toBe("idle");
});
it("cancels a provider watch immediately when the selected analysis changes", () => {
  const { controllers, resources } = setup();
  resources.providers.refresh(); resources.providers.watch();
  controllers.analysisSelection.publish(analysisKindRef("kind_b"));
  expect(resources.providers.read().status).toBe("idle");
});
it("uses confirmed deletion evidence for a job missing from an incomplete directory", () => {
  const item = jobSnapshot({ jobRef, projectRef: scope.projectRef });
  const jobs = createJobDirectoryController({ list: { status: "success", ...scope, httpStatus: 200,
    response: { schemaId: JOB_LIST_RESPONSE_SCHEMA_ID, projectRef: scope.projectRef,
      jobs: [item], nextCursor: testJobListCursor("page-two") }, cursorHistory: [] },
    createdJobs: [], selected: undefined, detailRead: { status: "idle" }
  });
  const { controllers, resources } = setup(jobs);
  resources.jobs.refresh(); resources.jobs.watch();
  jobs.removeJob(scope, jobRef);
  expect(resources.jobs.read().status).toBe("watching");
  const preparing = controllers.jobDeletion.admit(scope, jobRef)!;
  const running = controllers.jobDeletion.markRunning(preparing)!;
  controllers.jobDeletion.recordResult(running, { status: "committed" });
  expect(resources.jobs.read().status).toBe("idle");
});

it("ignores first-page Upload resets and unchanged replies, then observes metadata from another action", () => {
  const { controllers: c, resources } = setup();
  const upload: UploadMetadata = { uploadRef: `upload:sha256:${"a".repeat(64)}` as UploadRef,
    projectRef: scope.projectRef, creatorRef: scope.principalRef, description: "Original", byteLength: 1,
    createdAt: "2026-08-01T10:00:00Z", finalizedAt: null, contentHash: null };
  const first = c.uploads.beginRead(scope, refreshTarget(scope))!;
  c.uploads.completeRead(first, scope, { status: "success", response: { uploads: [upload], nextCursor: null } });
  resources.uploads.refresh(); resources.uploads.watch();
  const read = c.uploads.beginRead(scope, refreshTarget(scope))!;
  expect(resources.uploads.read().status).toBe("watching");
  c.uploads.completeRead(read, scope, { status: "success", response: { uploads: [{ ...upload }], nextCursor: null } });
  expect(resources.uploads.read().status).toBe("watching");
  c.uploads.observeMetadata(scope, { ...upload, description: "Updated" });
  expect(resources.uploads.read().status).toBe("idle");
  const target = { scope, uploadRef: upload.uploadRef };
  c.uploadDetails.complete(c.uploadDetails.begin(target)!, scope, { status: "success", response: upload });
  resources.uploadDetails.refresh(); resources.uploadDetails.watch();
  c.uploadDetails.acceptMetadata(target, { ...upload, description: "Updated" });
  expect(resources.uploadDetails.read().status).toBe("idle");
});

it("stops watching a partial Upload list when a known entry is deleted", () => {
  const { controllers: c, resources } = setup();
  const upload: UploadMetadata = { uploadRef: `upload:sha256:${"a".repeat(64)}` as UploadRef,
    projectRef: scope.projectRef, creatorRef: scope.principalRef, description: "Original", byteLength: 1,
    createdAt: "2026-08-01T10:00:00Z", finalizedAt: null, contentHash: null };
  const first = c.uploads.beginRead(scope, refreshTarget(scope))!;
  c.uploads.completeRead(first, scope, { status: "success", response: { uploads: [upload], nextCursor: "YWJj" as import("../../../src/api/upload-contract").UploadListCursor } });
  resources.uploads.refresh(); resources.uploads.watch();

  c.uploads.beginRefreshAfterDeletion(scope, upload.uploadRef);

  expect(resources.uploads.read().status).toBe("idle");
});
it("stops selected Job watching when another action merges its accepted snapshot", () => {
  const item = jobSnapshot({ jobRef, projectRef: scope.projectRef });
  const jobs = createJobDirectoryController({ list: { status: "idle" }, createdJobs: [],
    selected: selectJobSnapshot(scope, item), detailRead: { status: "idle" } });
  const { resources } = setup(jobs);
  resources.jobDetails.refresh(); resources.jobDetails.watch();
  jobs.mergeJobSnapshot(scope, jobSnapshot({ ...item, state: "closed" }));
  expect(resources.jobDetails.read().status).toBe("idle");
});
it("ignores provider drafts and unchanged reads but stops on accepted changed provider selection", () => {
  const { controllers: c, resources } = setup();
  const target = { ...scope, jobRef };
  const original = providerRef("provider:original");
  c.providerSelection.recordRead(c.providerSelection.beginRead(target)!, {
    status: "success", httpStatus: 200, response: { providerRefs: [original] } });
  resources.providerSelection.refresh(); resources.providerSelection.watch();
  const ready = c.providerSelection.read().workflow;
  if (ready.status !== "ready") throw new Error("Expected accepted provider selection.");
  const draft = c.providerSelection.beginEdit(ready)!;
  const changedDraft = c.providerSelection.replaceDraft(draft, [providerRef("provider:draft")])!;
  expect(resources.providerSelection.read().status).toBe("watching");
  c.providerSelection.cancelEdit(changedDraft);
  c.providerSelection.recordRead(c.providerSelection.beginRead(target)!, {
    status: "success", httpStatus: 200, response: { providerRefs: [original] } });
  expect(resources.providerSelection.read().status).toBe("watching");
  c.providerSelection.recordRead(c.providerSelection.beginRead(target)!, {
    status: "success", httpStatus: 200, response: { providerRefs: [providerRef("provider:changed")] } });
  expect(resources.providerSelection.read().status).toBe("idle");
});

it("keeps the Attempt watch through arrivals and progress, without renewing its deadline", () => {
  const { controllers: c, resources } = setup();
  resources.attempts.startWatch();
  const watching = resources.attempts.read();
  const target = { ...scope, jobRef };
  const item = { executionAttemptRef: executionAttemptRef(`execution_attempt:sha256:${"1".repeat(64)}`),
    providerRef: providerRef("provider:one"), startedAt: "2026-11-04T00:00:00Z",
    updatedAt: "2026-11-04T00:00:00Z", state: "in_progress" as const, providerCondition: null };
  for (const condition of [null, { code: "running", observedAt: "2026-11-04T00:00:10Z" }]) {
    const read = c.attempts.beginRead(target, refreshTarget(target))!;
    c.attempts.completeRead(read, { status: "success", httpStatus: 200,
      response: { attempts: [{ ...item, providerCondition: condition }], nextCursor: null } });
    expect(resources.attempts.read()).toEqual(watching);
  }
});
