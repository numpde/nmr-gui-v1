import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import { buildJobCreateUrl, buildUnsignedJobCreateBody } from "../../api/job-create";
import type { ApiClient } from "../../api/client";
import { requireJobCreateSpecification } from "../../api/contract";
import type { JobDescription } from "../../api/job-description";
import { JobDescriptionError, requireJobDescription } from "../../api/job-description";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import { RequestInputError } from "../../api/request-input-error";
import {
  jobCreateRenderSecrets
} from "./developer-request-evidence";
import type {
  JobCreateDraft,
  PreparedJobCreateAttempt
} from "./job-create-workflow";
import {
  type SignedJsonContext,
  type SignedRequestPreparer
} from "./signed-request-preparation";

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
  if (input.draft.analysisKindRef === null) {
    throw new RequestInputError({ code: "job-create-analysis-kind-missing" });
  }
  const { jobRef, operationRef } = input.draft.identity;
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
    jobRef,
    operationRef,
    projectRef: input.projectRef,
    analysisKindRef: input.draft.analysisKindRef,
    description,
    specification
  });
  const attempt = {
    actorRef: input.actorRef,
    draft: {
      identity: Object.freeze({ jobRef, operationRef }),
      analysisKindRef: input.draft.analysisKindRef,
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

export type SignedJobCreateContext = SignedJsonContext<"POST">;

export async function prepareSignedJobCreate(input: Readonly<{
  credential: ImportedSigningCredential;
  prepared: PreparedJobCreateAttempt;
  expectedApiOrigin: string;
  preparer: SignedRequestPreparer;
}>): Promise<SignedJobCreateContext> {
  const signed = await input.preparer.json({
    method: "POST",
    credential: input.credential,
    url: input.prepared.url,
    body: input.prepared.body,
    expectedApiOrigin: input.expectedApiOrigin
  });
  return Object.freeze({
    signedRequest: signed.signedRequest,
    renderSecrets: Object.freeze(jobCreateRenderSecrets({
      signingSecrets: signed.renderSecrets,
      attempt: input.prepared
    }))
  });
}
