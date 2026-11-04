import type { JobDeletionController } from "./job-deletion-controller";
import { jobDeletionProjectScope } from "./job-deletion-state";
import type { CredentialSessionController } from "./credential-session-controller";
import type { ProjectUsageController } from "./project-usage-controller";
import type { ProjectDirectoryController } from "./project-directory-controller";
import type { AnalysisKindController } from "./analysis-kind-controller";
import type { AnalysisProviderController } from "./analysis-provider-controller";
import type { UploadDirectoryController } from "./upload-directory-controller";
import type { SelectedUploadController } from "./selected-upload-controller";
import { jobDirectoryItemsForScope, type JobDirectoryController } from "./job-directory-controller";
import type { JobProviderSelectionController } from "./job-provider-selection-controller";
import type { ExecutionAttemptController } from "./execution-attempt-controller";
import type { AnalysisResultController } from "./analysis-result-controller";
import { sameCredentialRequestScope, type CredentialRequestScope } from "./credential-request-scope";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import { sameJobRequestScope, jobRequestScope, type JobRequestScope } from "./job-request-scope";
import { sameAnalysisProviderRequestScope, type AnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import { currentJobProviderSelection } from "./job-provider-selection-workflow";
import { createRefreshableResource, type RefreshableResource, type RefreshWatchCompletion } from "./refreshable-resource";
import { resourceRecords, type ResourceObservation } from "./resource-observation";

type Observed<Controller> = Pick<Controller, Extract<keyof Controller, "read" | "subscribe">>;
type Subscription = Readonly<{ subscribe: (listener: () => void) => () => void }>;
type ResourceScope = CredentialRequestScope | ProjectRequestScope | JobRequestScope |
  AnalysisProviderRequestScope | (ProjectRequestScope & Readonly<{ uploadRef: string }>);
export type WorkspaceRefreshResources = Readonly<Record<
  "projects" | "kinds" | "providers" | "uploads" | "uploadDetails" | "jobs" |
  "jobDetails" | "providerSelection" | "attempts" | "results",
  RefreshableResource
>>;
/** Data arrival completes discovery watches, but Attempt progress needs the whole bounded window. */
const WATCH_COMPLETION: Readonly<Record<keyof WorkspaceRefreshResources, RefreshWatchCompletion>> = {
  projects: "change", kinds: "change", providers: "change", uploads: "change",
  uploadDetails: "change", jobs: "change", jobDetails: "change", providerSelection: "change",
  attempts: "deadline", results: "change"
};

export type WorkspaceRefreshResourcePorts = Readonly<{
  controllers: Readonly<{
    credential: Observed<CredentialSessionController>;
    analysisSelection: Subscription;
    jobDeletion: Observed<JobDeletionController>;
    projects: Observed<ProjectDirectoryController>;
    projectUsage: Observed<ProjectUsageController>;
    kinds: Observed<AnalysisKindController>;
    providers: Observed<AnalysisProviderController>;
    uploads: Observed<UploadDirectoryController>;
    uploadDetails: Observed<SelectedUploadController>;
    jobs: Observed<JobDirectoryController>;
    providerSelection: Observed<JobProviderSelectionController>;
    attempts: Observed<ExecutionAttemptController>;
    results: Observed<AnalysisResultController>;
  }>;
  scope: Readonly<{
    credential: () => CredentialRequestScope | undefined;
    project: () => ProjectRequestScope | undefined;
    job: () => JobRequestScope | undefined;
    provider: () => AnalysisProviderRequestScope | undefined;
  }>;
  refresh: Readonly<Record<keyof WorkspaceRefreshResources, () => void>>;
}>;

/** Bind refresh sessions to accepted resource facts, keeping read admission in existing commands. */
export function createWorkspaceRefreshResources(ports: WorkspaceRefreshResourcePorts): WorkspaceRefreshResources {
  const { controllers: c, scope: scopes } = ports;
  const contextAuthorities: readonly Subscription[] = [
    c.credential, c.projects, c.kinds, c.jobs, c.analysisSelection, c.jobDeletion
  ];
  function resource(
    name: keyof WorkspaceRefreshResources,
    owner: Subscription,
    scope: () => ResourceScope | undefined,
    observation: () => ResourceObservation | undefined,
    related: readonly Subscription[] = []
  ): RefreshableResource {
    const authorities = [...new Set([...contextAuthorities, owner, ...related])];
    return createRefreshableResource({
      watchCompletion: WATCH_COMPLETION[name],
      read: () => ({ scope: scope(), observation: observation() }),
      subscribe: listener => {
        const disconnect = authorities.map(authority => authority.subscribe(listener));
        return () => disconnect.forEach(unsubscribe => unsubscribe());
      },
      refresh: ports.refresh[name]
    });
  }
  const projects = resource("projects", c.projects, () => scopes.project() ?? scopes.credential(), () => {
    const state = c.projects.read().discovery;
    const scope = scopes.credential();
    if (scope === undefined || state.status === "idle" || !sameCredentialRequestScope(state, scope)) return;
    const selectedScope = scopes.project();
    const usage = c.projectUsage.read();
    const selectedUsage = selectedScope !== undefined && usage.status !== "idle" &&
      sameProjectRequestScope(usage.scope, selectedScope) ? usage.usage?.resources : undefined;
    return resourceRecords(state.projects.map(project => ({ ...project,
      usage: project.projectRef === selectedScope?.projectRef ? selectedUsage : undefined
    })), item => item.projectRef, state.status === "success" && state.nextCursor === null);
  }, [c.projectUsage]);
  const kinds = resource("kinds", c.kinds, scopes.project, () => {
    const state = c.kinds.read();
    const scope = scopes.project();
    if (scope === undefined || state.status === "idle" || !sameProjectRequestScope(state, scope)) return;
    return resourceRecords(state.analysisKinds, item => item.analysisKindRef,
      state.status === "success" && state.nextCursor === null);
  });
  const providers = resource("providers", c.providers, scopes.provider, () => {
    const state = c.providers.read();
    const scope = scopes.provider();
    if (scope === undefined || state.status === "idle" || !sameAnalysisProviderRequestScope(state, scope)) return;
    return resourceRecords(state.providers, item => item.providerRef,
      state.status === "success" && state.nextCursor === null);
  });
  const uploads = resource("uploads", c.uploads, scopes.project, () => {
    const state = c.uploads.read();
    const scope = scopes.project();
    if (scope === undefined || state.status === "idle" || !sameProjectRequestScope(state.scope, scope)) return;
    return { ...resourceRecords(state.page.uploads, item => item.uploadRef,
      state.status === "success" && state.page.nextCursor === null),
      ...(state.removed === undefined ? {} : { removed: new Set(state.removed) }) };
  });
  function uploadDetailScope(): ResourceScope | undefined {
    const scope = scopes.project();
    const state = c.uploadDetails.read();
    return scope !== undefined && state.status !== "idle" && sameProjectRequestScope(state.target.scope, scope)
      ? { ...scope, uploadRef: state.target.uploadRef } : undefined;
  }
  const uploadDetails = resource("uploadDetails", c.uploadDetails, uploadDetailScope, () => {
    const state = c.uploadDetails.read();
    if (uploadDetailScope() === undefined || state.status === "idle" || state.upload === undefined) return;
    return { records: new Map([["metadata", state.upload]]), complete: true };
  });
  const jobs = resource("jobs", c.jobs, scopes.project, () => {
    const state = c.jobs.read();
    const scope = scopes.project();
    if (scope === undefined) return;
    // Created Job observations may precede a directory read; the helper validates each scope.
    const items = jobDirectoryItemsForScope(state, scope);
    const list = state.list;
    const acceptedList = list.status !== "idle" && sameProjectRequestScope(list, scope) && list.response != null;
    const deletion = c.jobDeletion.read();
    const removed = deletion.status === "committed" && sameProjectRequestScope(jobDeletionProjectScope(deletion), scope)
      ? new Set([deletion.jobRef]) : undefined;
    if (!acceptedList && items.length === 0 && removed === undefined) return;
    return { ...resourceRecords(items, item => item.jobRef,
      acceptedList && list.status === "success" && list.response.nextCursor === null),
      ...(removed === undefined ? {} : { removed }) };
  });
  const jobDetails = resource("jobDetails", c.jobs, scopes.job, () => {
    const state = c.jobs.read().selected;
    const scope = scopes.job();
    if (scope === undefined || state === undefined || state.observation === "conflicted" ||
        !sameJobRequestScope(jobRequestScope(state.target.scope, state.target.selection), scope)) return;
    const records = new Map<string, unknown>([["snapshot", state.snapshot]]);
    if (state.specification !== undefined) records.set("specification", state.specification);
    return { records, complete: state.specification !== undefined };
  });
  const providerSelection = resource("providerSelection", c.providerSelection, scopes.job, () => {
    const scope = scopes.job();
    const refs = scope === undefined ? undefined : currentJobProviderSelection(c.providerSelection.read().workflow, scope);
    return refs === undefined ? undefined : resourceRecords(refs, ref => ref, true);
  });
  const attempts = resource("attempts", c.attempts, scopes.job, () => {
    const state = c.attempts.read();
    const scope = scopes.job();
    if (scope === undefined || state.status === "idle" || !sameJobRequestScope(state, scope)) return;
    return resourceRecords(state.attempts, item => item.executionAttemptRef,
      state.status === "success" && state.nextCursor === null);
  });
  const results = resource("results", c.results, scopes.job, () => {
    const state = c.results.read().list;
    const scope = scopes.job();
    if (scope === undefined || state.status === "idle" || !sameJobRequestScope(state, scope)) return;
    return resourceRecords(state.results, item => item.analysisResultRef,
      state.status === "success" && state.nextCursor === null);
  });
  return { projects, kinds, providers, uploads, uploadDetails, jobs, jobDetails,
    providerSelection, attempts, results };
}
