import {
  buildJobAnalysisResultReadUrl,
  type JobAnalysisResultReadSuccess,
  type runJobAnalysisResultRead
} from "../../api/job-analysis-result-read";
import { createApiClient } from "../../api/client";
import type {
  RememberedSigningCredentialStore
} from "../../auth/remembered-signing-credential";
import type { ApiRuntimeConfig } from "../../config/runtime-config";
import type { SignedRequestPreparer } from "../workspace/signed-request-preparation";
import { redactedReadFailureMessage } from "../workspace/signed-read-failure-message";
import type { ResultViewerRoute } from "./result-viewer-route";

export type ResultViewerPorts = Readonly<{
  rememberedSigningCredentialStore: RememberedSigningCredentialStore;
  runJobAnalysisResultRead: (
    request: Parameters<typeof runJobAnalysisResultRead>[0]
  ) => ReturnType<typeof runJobAnalysisResultRead>;
  signedRequestPreparer: Pick<SignedRequestPreparer, "get">;
}>;

export type ResultViewerLoadResult =
  | Readonly<{ status: "success"; response: JobAnalysisResultReadSuccess }>
  | Readonly<{ status: "error"; message: string }>;

export async function loadResultViewer(
  route: ResultViewerRoute,
  runtimeConfig: ApiRuntimeConfig,
  ports: ResultViewerPorts,
  signal: AbortSignal
): Promise<ResultViewerLoadResult> {
  const remembered = await ports.rememberedSigningCredentialStore.read();
  const matches = remembered.credentials.filter((candidate) =>
    candidate.apiOrigin === runtimeConfig.nmrApiOrigin &&
    candidate.credential.credentialId === route.credentialRef
  );
  if (matches.length !== 1) {
    return {
      status: "error",
      message: matches.length === 0
        ? "The requested credential is not saved for this API."
        : "More than one saved credential matches this link."
    };
  }
  if (signal.aborted) return abortedLoad();
  const credential = matches[0]!.credential;
  const apiClient = createApiClient(runtimeConfig);
  const signedRequest = await ports.signedRequestPreparer.get({
    credential,
    url: buildJobAnalysisResultReadUrl(apiClient, route),
    expectedApiOrigin: apiClient.origin
  });
  if (signal.aborted) return abortedLoad();
  const result = await ports.runJobAnalysisResultRead({
    signedRequest,
    expectedApiOrigin: apiClient.origin,
    signal
  });
  if (result.status === "success") return result;
  return {
    status: "error",
    message: redactedReadFailureMessage(result, [
      route.credentialRef,
      route.jobRef,
      route.analysisResultRef
    ])
  };
}

export function resultViewerLoadFailure(): ResultViewerLoadResult {
  return {
    status: "error",
    message: "The result could not be loaded."
  };
}

function abortedLoad(): ResultViewerLoadResult {
  return { status: "error", message: "The result load was stopped." };
}
