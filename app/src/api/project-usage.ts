/** Reads one authorized Project-wide quota snapshot without converting exact decimal strings. */
import type { components } from "../generated/nmr-api/public-api";
import { operation as generatedOperation } from "../generated/nmr-api/operation-projectUsage";
import type { ApiClient } from "./client";
import type { ProjectRef } from "./project-ref";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { executeSignedJsonFetch, type SignedGetRequest } from "./signed-fetch-transport";
import { malformedSignedReadFailure, mapSignedReadFailure, type SignedReadFailure } from "./signed-read-failure";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

export type ProjectUsage = components["schemas"]["ProjectUsageResponseV1"];
export type ProjectUsageResult = Readonly<{ status: "success"; httpStatus: 200; response: ProjectUsage }> | SignedReadFailure;
const operation = apiOperation(generatedOperation);
const success = singleJsonSuccess(generatedOperation);
const messages = {
  malformedResponseTitle: "The Project usage response could not be verified.",
  timeout: "Loading Project usage timed out. Try refreshing usage again.",
  responseTooLarge: "The Project usage response exceeded the client limit.",
  networkError: "Project usage could not be loaded. Check your connection and refresh usage again."
};

export function buildProjectUsageUrl(api: ApiClient, projectRef: ProjectRef): string {
  return api.url(`/v1/projects/${projectRef}/usage`);
}

export async function runProjectUsage(request: SignedGetRequest & Readonly<{ projectRef: ProjectRef }>,
  fetchImpl: typeof fetch = globalThis.fetch): Promise<ProjectUsageResult> {
  const url = new URL(request.signedRequest.url);
  if (url.pathname !== generatedOperation.pathTemplate.replace("{project_ref}", request.projectRef) || url.search !== "" || url.hash !== "") {
    throw new Error("Reading Project usage requires the selected Project path without query parameters.");
  }
  const result = await executeSignedJsonFetch(request, operation, fetchImpl);
  if (result.kind !== "response") return mapSignedReadFailure(result, messages);
  const parsed = tryParseJsonWithUniqueObjectNames(result.bodyText);
  if (result.httpStatus !== success.status || !parsed.ok || !success.validate(parsed.value) ||
      parsed.value.project_ref !== request.projectRef) {
    return malformedSignedReadFailure(result.httpStatus, messages.malformedResponseTitle);
  }
  return { status: "success", httpStatus: success.status, response: parsed.value };
}
