import { describe, expect, it } from "vitest";

import {
  createCredentialNavigationRetention,
  planCredentialNavigationResume,
  type CredentialNavigationResumeContext
} from "../../../src/features/workspace/credential-navigation-retention";
import type {
  RememberedSigningCredentialIdentity
} from "../../../src/auth/remembered-signing-credential";
import type { ProjectRef } from "../../../src/api/project-ref";
import type { AnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import type { JobRef } from "../../../src/api/job-ref";
import {
  testAnalysisKindListCursor,
  testJobListCursor,
  testProjectListCursor
} from "../helpers/list-cursor-token";

function identity(
  apiOrigin: string,
  credentialId: string,
  fingerprint: string
): RememberedSigningCredentialIdentity {
  return {
    apiOrigin,
    credentialId: credentialId as RememberedSigningCredentialIdentity["credentialId"],
    publicKeyFingerprint: fingerprint as RememberedSigningCredentialIdentity["publicKeyFingerprint"]
  };
}

describe("credential navigation retention", () => {
  it("isolates navigation by API origin and exact credential identity", () => {
    const retention = createCredentialNavigationRetention();
    const first = identity("https://one.example", "credential:user:demo", "key:a");
    const rotated = identity("https://one.example", "credential:user:demo", "key:b");
    const otherOrigin = identity("https://two.example", "credential:user:demo", "key:a");
    retention.remember(first, {
      projectRef: "project:first" as ProjectRef,
      projectPageCount: 1,
      analysisKindRef: null,
      analysisKindPageCount: 0,
      jobRef: null,
      jobPageCount: 0
    });

    expect(retention.recall(first, 7)?.navigation.projectRef).toBe(
      "project:first"
    );
    expect(retention.recall(first, 7)?.credentialRevision).toBe(7);
    expect(retention.recall(rotated, 8)).toBeNull();
    expect(retention.recall(otherOrigin, 8)).toBeNull();

    retention.remember(first, {
      projectRef: "project:first" as ProjectRef,
      projectPageCount: 3,
      analysisKindRef: null,
      analysisKindPageCount: 0,
      jobRef: null,
      jobPageCount: 0
    });
    retention.remember(first, {
      projectRef: "project:first" as ProjectRef,
      projectPageCount: 1,
      analysisKindRef: null,
      analysisKindPageCount: 0,
      jobRef: null,
      jobPageCount: 0
    });
    expect(retention.recall(first, 8)?.navigation.projectPageCount).toBe(3);

    retention.remember(rotated, {
      projectRef: "project:rotated" as ProjectRef,
      projectPageCount: 1,
      analysisKindRef: null,
      analysisKindPageCount: 0,
      jobRef: null,
      jobPageCount: 0
    });
    retention.retainOnlyForOrigin(first.apiOrigin, [first]);
    expect(retention.recall(first, 8)).not.toBeNull();
    expect(retention.recall(rotated, 8)).toBeNull();

    retention.remove(first);
    expect(retention.recall(first, 9)).toBeNull();
  });

  it("dismisses a different origin and never exceeds retained page depth", () => {
    const retention = createCredentialNavigationRetention();
    const first = identity("https://one.example", "credential:user:demo", "key:a");
    retention.remember(first, {
      projectRef: "project:missing" as ProjectRef,
      projectPageCount: 1,
      analysisKindRef: null,
      analysisKindPageCount: 0,
      jobRef: null,
      jobPageCount: 0
    });
    const resume = retention.recall(first, 4);
    if (resume === null) throw new Error("Missing retained navigation fixture.");
    const context = {
      credentialRevision: 4,
      resume,
      projects: {
        discovery: {
          status: "success",
          apiOrigin: first.apiOrigin,
          credentialRevision: 4,
          principalRef: "principal:user:demo",
          httpStatus: 200,
          projects: [],
          cursorHistory: [],
          nextCursor: testProjectListCursor("next")
        },
        selection: undefined
      },
      projectScope: undefined,
      analysisKinds: { status: "idle" },
      selectedAnalysisKindRef: null,
      analysisKindSelectionAllowed: true,
      jobs: {
        list: { status: "idle" },
        selected: undefined,
        detailRead: { status: "idle" }
      }
    } as unknown as Omit<CredentialNavigationResumeContext, "currentIdentity">;

    expect(planCredentialNavigationResume({
      ...context,
      currentIdentity: identity(
        "https://two.example",
        "credential:user:demo",
        "key:a"
      )
    }).kind).toBe("dismiss");
    expect(planCredentialNavigationResume({
      ...context,
      currentIdentity: first
    }).kind).toBe("complete");
  });

  it("restores proven Analysis and Job page depth before completing", () => {
    const currentIdentity = identity(
      "https://one.example",
      "credential:user:demo",
      "key:a"
    );
    const projectRef = "project:first" as ProjectRef;
    const analysisKindRef = "analysis_kind:first" as AnalysisKindRef;
    const jobRef = "job:first" as JobRef;
    const projectScope = {
      apiOrigin: currentIdentity.apiOrigin,
      credentialRevision: 4,
      principalRef: "principal:user:demo",
      projectRef
    };
    const common = {
      currentIdentity,
      credentialRevision: 4,
      resume: {
        identity: currentIdentity,
        credentialRevision: 4,
        navigation: {
          projectRef,
          projectPageCount: 1,
          analysisKindRef,
          analysisKindPageCount: 2,
          jobRef,
          jobPageCount: 2
        }
      },
      projects: {
        discovery: {
          status: "success",
          ...projectScope,
          projects: [{ projectRef }],
          cursorHistory: [],
          nextCursor: null,
          httpStatus: 200
        },
        selection: { ...projectScope, selection: projectRef }
      },
      projectScope,
      selectedAnalysisKindRef: analysisKindRef,
      analysisKindSelectionAllowed: true
    };
    const jobs = {
      list: {
        status: "success",
        ...projectScope,
        response: {
          projectRef,
          jobs: [{ jobRef, projectRef }],
          nextCursor: testJobListCursor("next")
        },
        cursorHistory: [],
        httpStatus: 200
      },
      selected: {
        observation: "current",
        target: { scope: projectScope, selection: jobRef }
      },
      detailRead: { status: "idle" }
    };

    expect(planCredentialNavigationResume({
      ...common,
      resume: {
        ...common.resume,
        navigation: { ...common.resume.navigation, projectPageCount: 2 }
      },
      projects: {
        ...common.projects,
        discovery: {
          ...common.projects.discovery,
          nextCursor: testProjectListCursor("next")
        }
      },
      analysisKinds: { status: "idle" },
      jobs
    } as unknown as CredentialNavigationResumeContext).kind).toBe(
      "continue-projects"
    );
    expect(planCredentialNavigationResume({
      ...common,
      analysisKinds: {
        status: "success",
        ...projectScope,
        analysisKinds: [{ analysisKindRef }],
        cursorHistory: [],
        nextCursor: testAnalysisKindListCursor("next"),
        httpStatus: 200
      },
      jobs
    } as unknown as CredentialNavigationResumeContext).kind).toBe(
      "continue-analysis-kinds"
    );
    expect(planCredentialNavigationResume({
      ...common,
      analysisKinds: {
        status: "success",
        ...projectScope,
        analysisKinds: [{ analysisKindRef }],
        cursorHistory: [testAnalysisKindListCursor("previous")],
        nextCursor: null,
        httpStatus: 200
      },
      jobs
    } as unknown as CredentialNavigationResumeContext).kind).toBe(
      "continue-jobs"
    );
  });
});
