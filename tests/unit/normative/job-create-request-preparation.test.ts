import { describe, expect, it } from "vitest";

import { createApiClient } from "../../../src/api/client";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { prepareJobCreateAttempt } from "../../../src/features/workspace/job-create-request-preparation";
import type { JobCreateDraft } from "../../../src/features/workspace/job-create-workflow";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";

const draft: JobCreateDraft = {
  identity: {
    jobRef: requireJobRef("test Job", "job:one"),
    operationRef: requireOperationRef("test operation", "operation:one")
  },
  analysisKindRef: analysisKindRef("nmr"),
  description: requireJobDescription("test description", "Proton reference calculation"),
  specification: testJobSpecification("1H NMR: delta 7.45 (m, 5H)")
};

describe("Job-create request preparation", () => {
  it("detaches the exact actor, draft, body, and URL", () => {
    const attempt = prepareJobCreateAttempt({
      actorRef: requirePrincipalRef("test actor", "principal:one"),
      apiClient: createApiClient({ nmrApiOrigin: "https://api.example.test" }),
      draft,
      projectRef: projectRef("project:alpha")
    });

    expect(attempt.actorRef).toBe("principal:one");
    expect(attempt.projectRef).toBe("project:alpha");
    expect(attempt.url).toBe("https://api.example.test/v1/jobs");
    expect(JSON.parse(attempt.body)).toMatchObject({
      job_ref: "job:one",
      operation_ref: "operation:one",
      project_ref: "project:alpha",
      analysis_kind_ref: "nmr"
    });
    expect(Object.isFrozen(attempt)).toBe(true);
    expect(Object.isFrozen(attempt.draft)).toBe(true);
    expect(Object.isFrozen(attempt.draft.identity)).toBe(true);
  });

  it.each([
    ["identity", { identity: null }],
    ["AnalysisKind", { analysisKindRef: null }],
    ["description", { description: "" }],
    ["specification", { specification: undefined }]
  ])("preserves validation for missing or invalid %s", (_name, override) => {
    expect(() => prepareJobCreateAttempt({
      actorRef: requirePrincipalRef("test actor", "principal:one"),
      apiClient: createApiClient({ nmrApiOrigin: "https://api.example.test" }),
      draft: { ...draft, ...override } as unknown as JobCreateDraft,
      projectRef: projectRef("project:alpha")
    })).toThrow();
  });
});
