import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  rememberedSigningCredentialIdentity,
  type RememberedSigningCredential,
  type RememberedSigningCredentialIdentity
} from "../../auth/remembered-signing-credential";
import {
  analysisKindItemsForScope,
  type AnalysisKindDiscoveryState
} from "./analysis-kind-discovery-state";
import type { JobDirectoryState } from "./job-directory-controller";
import { jobListResponseForScope } from "./job-list-state";
import type { ProjectDirectoryState } from "./project-directory-controller";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type CredentialNavigation = Readonly<{
  projectRef: ProjectRef | null;
  projectPageCount: number;
  analysisKindRef: AnalysisKindRef | null;
  analysisKindPageCount: number;
  jobRef: JobRef | null;
  jobPageCount: number;
}>;

export type CredentialNavigationResume = Readonly<{
  identity: RememberedSigningCredentialIdentity;
  credentialRevision: number;
  navigation: CredentialNavigation;
}>;

export type CredentialNavigationRetention = Readonly<{
  remember: (
    identity: RememberedSigningCredentialIdentity,
    navigation: CredentialNavigation
  ) => void;
  recall: (
    identity: RememberedSigningCredentialIdentity,
    credentialRevision: number
  ) => CredentialNavigationResume | null;
  remove: (identity: RememberedSigningCredentialIdentity) => void;
  retainOnlyForOrigin: (
    apiOrigin: string,
    identities: readonly RememberedSigningCredentialIdentity[]
  ) => void;
  clear: () => void;
}>;

export type CredentialNavigationResumeAction =
  | Readonly<{ kind: "wait" | "complete" | "dismiss" }>
  | Readonly<{
      kind: "continue-projects" | "continue-analysis-kinds" | "continue-jobs";
    }>
  | Readonly<{ kind: "select-project"; projectRef: ProjectRef }>
  | Readonly<{ kind: "select-analysis-kind"; analysisKindRef: AnalysisKindRef }>
  | Readonly<{ kind: "select-job"; jobRef: JobRef }>;

export type CredentialNavigationResumeContext = Readonly<{
  currentIdentity: RememberedSigningCredentialIdentity | null;
  credentialRevision: number;
  resume: CredentialNavigationResume;
  projects: ProjectDirectoryState;
  projectScope: ProjectRequestScope | undefined;
  analysisKinds: AnalysisKindDiscoveryState;
  selectedAnalysisKindRef: AnalysisKindRef | null;
  analysisKindSelectionAllowed: boolean;
  jobs: JobDirectoryState;
}>;

function identityKey(identity: RememberedSigningCredentialIdentity): string {
  return JSON.stringify([
    identity.apiOrigin,
    identity.credentialId,
    identity.publicKeyFingerprint
  ]);
}

export function navigationIdentitiesForRememberedCredentials(
  credentials: readonly RememberedSigningCredential[]
): readonly RememberedSigningCredentialIdentity[] {
  return credentials.map(rememberedSigningCredentialIdentity);
}

function sameCredentialNavigationIdentity(
  left: RememberedSigningCredentialIdentity,
  right: RememberedSigningCredentialIdentity
): boolean {
  return identityKey(left) === identityKey(right);
}

export function planCredentialNavigationResume({
  currentIdentity,
  credentialRevision,
  resume,
  projects,
  projectScope,
  analysisKinds,
  selectedAnalysisKindRef,
  analysisKindSelectionAllowed,
  jobs
}: CredentialNavigationResumeContext): CredentialNavigationResumeAction {
  if (
    currentIdentity === null ||
    resume.credentialRevision !== credentialRevision ||
    !sameCredentialNavigationIdentity(resume.identity, currentIdentity)
  ) return { kind: "dismiss" };

  const intended = resume.navigation;
  const projectDiscovery = projects.discovery;
  const shouldContinueProjects = projectDiscovery.status === "success" &&
    projectDiscovery.nextCursor !== null &&
    projectDiscovery.cursorHistory.length + 1 < intended.projectPageCount;
  if (intended.projectRef === null) {
    if (projectDiscovery.status === "idle" || projectDiscovery.status === "running") {
      return { kind: "wait" };
    }
    return shouldContinueProjects
      ? { kind: "continue-projects" }
      : { kind: "complete" };
  }
  if (projects.selection?.selection !== intended.projectRef) {
    if (projectDiscovery.status === "idle" || projectDiscovery.status === "running") {
      return { kind: "wait" };
    }
    if (shouldContinueProjects) return { kind: "continue-projects" };
    if (projectDiscovery.projects.some(
      (project) => project.projectRef === intended.projectRef
    )) return { kind: "select-project", projectRef: intended.projectRef };
    return projectDiscovery.status === "success"
      ? { kind: "complete" }
      : { kind: "wait" };
  }

  if (shouldContinueProjects) return { kind: "continue-projects" };

  if (projectScope === undefined) return { kind: "wait" };
  const intendedAnalysisKindRef = intended.analysisKindRef;
  if (
    intendedAnalysisKindRef !== null &&
    selectedAnalysisKindRef !== intendedAnalysisKindRef &&
    analysisKindSelectionAllowed
  ) {
    if (analysisKinds.status === "idle" || analysisKinds.status === "running") {
      return { kind: "wait" };
    }
    if (
      analysisKinds.status === "success" &&
      analysisKinds.nextCursor !== null &&
      analysisKinds.cursorHistory.length + 1 < intended.analysisKindPageCount
    ) return { kind: "continue-analysis-kinds" };
    if (analysisKindItemsForScope(analysisKinds, projectScope).some(
      (kind) => kind.analysisKindRef === intendedAnalysisKindRef
    )) {
      return {
        kind: "select-analysis-kind",
        analysisKindRef: intendedAnalysisKindRef
      };
    }
    if (analysisKinds.status !== "success") return { kind: "wait" };
  }

  const shouldContinueAnalysisKinds = analysisKinds.status === "success" &&
    analysisKinds.nextCursor !== null &&
    analysisKinds.cursorHistory.length + 1 < intended.analysisKindPageCount;
  if (shouldContinueAnalysisKinds) return { kind: "continue-analysis-kinds" };

  const response = jobListResponseForScope(jobs.list, projectScope);
  const shouldContinueJobs = response !== null &&
    jobs.list.status === "success" &&
    response.nextCursor !== null &&
    jobs.list.cursorHistory.length + 1 < intended.jobPageCount;
  if (intended.jobRef === null) {
    if (response === null) return { kind: "wait" };
    return shouldContinueJobs ? { kind: "continue-jobs" } : { kind: "complete" };
  }
  if (
    jobs.selected?.observation !== "conflicted" &&
    jobs.selected?.target.selection === intended.jobRef &&
    sameProjectRequestScope(jobs.selected.target.scope, projectScope)
  ) {
    return shouldContinueJobs ? { kind: "continue-jobs" } : { kind: "complete" };
  }
  if (response === null) return { kind: "wait" };
  if (shouldContinueJobs) return { kind: "continue-jobs" };
  if (response.jobs.some((job) => job.jobRef === intended.jobRef)) {
    return { kind: "select-job", jobRef: intended.jobRef };
  }
  return jobs.list.status === "success"
    ? { kind: "complete" }
    : { kind: "wait" };
}

/** Retains navigation intent without retaining request or response authority. */
export function createCredentialNavigationRetention(): CredentialNavigationRetention {
  const remembered = new Map<string, Readonly<{
    identity: RememberedSigningCredentialIdentity;
    navigation: CredentialNavigation;
  }>>();

  return Object.freeze({
    remember: (identity, navigation) => {
      const key = identityKey(identity);
      const previous = remembered.get(key)?.navigation;
      const sameProject = previous?.projectRef === navigation.projectRef;
      const sameAnalysis = sameProject &&
        previous?.analysisKindRef === navigation.analysisKindRef;
      const sameJob = sameProject && previous?.jobRef === navigation.jobRef;
      remembered.set(key, Object.freeze({
        identity: Object.freeze({ ...identity }),
        navigation: Object.freeze({
          ...navigation,
          projectPageCount: sameProject
            ? Math.max(previous.projectPageCount, navigation.projectPageCount)
            : navigation.projectPageCount,
          analysisKindPageCount: sameAnalysis
            ? Math.max(
                previous.analysisKindPageCount,
                navigation.analysisKindPageCount
              )
            : navigation.analysisKindPageCount,
          jobPageCount: sameJob
            ? Math.max(previous.jobPageCount, navigation.jobPageCount)
            : navigation.jobPageCount
        })
      }));
    },
    recall: (identity, credentialRevision) => {
      const retained = remembered.get(identityKey(identity));
      return retained === undefined
        ? null
        : Object.freeze({
            identity: retained.identity,
            credentialRevision,
            navigation: retained.navigation
          });
    },
    remove: (identity) => {
      remembered.delete(identityKey(identity));
    },
    retainOnlyForOrigin: (apiOrigin, identities) => {
      const retainedKeys = new Set(identities.map(identityKey));
      for (const [key, retained] of remembered) {
        if (
          retained.identity.apiOrigin === apiOrigin &&
          !retainedKeys.has(key)
        ) remembered.delete(key);
      }
    },
    clear: () => {
      remembered.clear();
    }
  });
}
