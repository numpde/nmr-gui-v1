import { buildJobCreateUrl, buildUnsignedJobCreateBody } from "../../api/job-create";
import type { ApiClient } from "../../api/client";
import { requireJobCreateSpecification } from "../../api/job-create";
import type { JobDescription } from "../../api/job-description";
import { JobDescriptionError, requireJobDescription } from "../../api/job-description";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import { RequestInputError } from "../../api/request-input-error";
import type {
  JobCreateDraft,
  PreparedJobCreateAttempt
} from "./job-create-workflow";

export function prepareJobCreateAttempt(input: Readonly<{
  actorRef: PrincipalRef;
  apiClient: ApiClient;
  draft: JobCreateDraft;
  projectRef: ProjectRef;
}>): PreparedJobCreateAttempt {
  const specification = requireJobCreateSpecification(input.draft.specification);
  if (input.draft.identity === null) {
    throw new RequestInputError({ code: "job-create-identity-missing" });
  }
  const analysisKindRef = input.draft.analysisKindSelection.ref;
  if (analysisKindRef === null) {
    throw new RequestInputError({ code: "job-create-analysis-kind-missing" });
  }
  const { operationRef } = input.draft.identity;
  let description: JobDescription;
  try {
    description = requireJobDescription("Job description", input.draft.description);
  } catch (error) {
    if (!(error instanceof JobDescriptionError)) throw error;
    throw new RequestInputError({
      code: "job-create-description-invalid",
      reason: error.kind
    });
  }
  const body = buildUnsignedJobCreateBody({
    operationRef,
    projectRef: input.projectRef,
    analysisKindRef,
    description,
    specification
  });
  const attempt = {
    actorRef: input.actorRef,
    analysisKindSelection: Object.isFrozen(input.draft.analysisKindSelection)
      ? input.draft.analysisKindSelection : Object.freeze({ ...input.draft.analysisKindSelection }),
    draft: {
      identity: Object.freeze({ operationRef }),
      analysisKindRef,
      description,
      specification
    },
    projectRef: input.projectRef,
    body,
    url: buildJobCreateUrl(input.apiClient)
  };
  return Object.freeze({
    ...attempt,
    draft: Object.freeze(attempt.draft)
  });
}
