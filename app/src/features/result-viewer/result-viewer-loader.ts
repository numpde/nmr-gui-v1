import {
  buildJobAnalysisResultReadUrl,
  type JobAnalysisResultReadSuccess,
  type runJobAnalysisResultRead
} from "../../api/job-analysis-result-read";
import { createApiClient } from "../../api/client";
import {
  buildJobReadUrl,
  type JobReadSuccess,
  type runJobRead
} from "../../api/job-read";
import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type {
  RememberedSigningCredentialStore
} from "../../auth/remembered-signing-credential";
import type { ApiRuntimeConfig } from "../../config/runtime-config";
import type { SignedRequestPreparer } from "../workspace/signed-request-preparation";
import { redactedReadFailureMessage } from "../workspace/signed-read-failure-message";
import type { ResultViewerRoute } from "./result-viewer-route";

export type ResultViewerPorts = Readonly<{
  rememberedSigningCredentialStore: RememberedSigningCredentialStore;
  runJobRead: (
    request: Parameters<typeof runJobRead>[0]
  ) => ReturnType<typeof runJobRead>;
  runJobAnalysisResultRead: (
    request: Parameters<typeof runJobAnalysisResultRead>[0]
  ) => ReturnType<typeof runJobAnalysisResultRead>;
  signedRequestPreparer: Pick<SignedRequestPreparer, "get">;
}>;

export type ViewerResource<Result> =
  | Readonly<{ status: "success"; response: Result }>
  | Readonly<{ status: "error"; message: string }>;

export type ResultViewerReadPreparation =
  | Readonly<{ status: "error"; message: string }>
  | Readonly<{
      status: "ready";
      principalRef: string;
      readJob: (signal: AbortSignal) => Promise<ViewerResource<JobReadSuccess> | undefined>;
      readResult: (
        signal: AbortSignal
      ) => Promise<ViewerResource<JobAnalysisResultReadSuccess> | undefined>;
    }>;

export async function prepareResultViewerReads(
  route: ResultViewerRoute,
  runtimeConfig: ApiRuntimeConfig,
  ports: ResultViewerPorts,
  signal: AbortSignal
): Promise<ResultViewerReadPreparation> {
  let remembered;
  try {
    remembered = await ports.rememberedSigningCredentialStore.read();
  } catch {
    return {
      status: "error",
      message: "This page could not read the saved credential from browser storage. Allow storage for this site, then retry."
    };
  }
  const matches = remembered.credentials.filter((candidate) =>
    candidate.apiOrigin === runtimeConfig.nmrApiOrigin &&
    candidate.credential.credentialId === route.credentialRef
  );
  if (matches.length !== 1) {
    return {
      status: "error",
      message: matches.length === 0
        ? "The requested credential is not saved for this API. Open the workspace and import the credential requested by this link, then retry."
        : "More than one saved credential matches this link."
    };
  }
  if (signal.aborted) return stoppedPreparation();
  const credential = matches[0]!.credential;
  const apiClient = createApiClient(runtimeConfig);
  return Object.freeze({
    status: "ready",
    principalRef: credential.principalRef,
    readJob: (readSignal: AbortSignal) => loadViewerJob(
      route,
      credential,
      apiClient,
      ports,
      readSignal
    ),
    readResult: (readSignal: AbortSignal) => loadViewerResult(
      route,
      credential,
      apiClient,
      ports,
      readSignal
    )
  });
}

async function loadViewerJob(
  route: ResultViewerRoute,
  credential: ImportedSigningCredential,
  apiClient: ReturnType<typeof createApiClient>,
  ports: ResultViewerPorts,
  signal: AbortSignal
): Promise<ViewerResource<JobReadSuccess> | undefined> {
  if (signal.aborted) return undefined;
  let signedRequest;
  try {
    signedRequest = await ports.signedRequestPreparer.get({
      credential,
      url: buildJobReadUrl(apiClient, route),
      expectedApiOrigin: apiClient.origin
    });
  } catch {
    return { status: "error", message: "Job details could not be loaded." };
  }
  if (signal.aborted) return undefined;
  let result;
  try {
    result = await ports.runJobRead({
      signedRequest,
      expectedApiOrigin: apiClient.origin,
      signal
    });
  } catch {
    return { status: "error", message: "Job details could not be loaded." };
  }
  if (result.status === "success") return result;
  return {
    status: "error",
    message: redactedReadFailureMessage(result, [
      route.credentialRef,
      route.jobRef
    ])
  };
}

async function loadViewerResult(
  route: ResultViewerRoute,
  credential: ImportedSigningCredential,
  apiClient: ReturnType<typeof createApiClient>,
  ports: ResultViewerPorts,
  signal: AbortSignal
): Promise<ViewerResource<JobAnalysisResultReadSuccess> | undefined> {
  if (signal.aborted) return undefined;
  let signedRequest;
  try {
    signedRequest = await ports.signedRequestPreparer.get({
      credential,
      url: buildJobAnalysisResultReadUrl(apiClient, route),
      expectedApiOrigin: apiClient.origin
    });
  } catch {
    return { status: "error", message: "The result could not be loaded." };
  }
  if (signal.aborted) return undefined;
  let result;
  try {
    result = await ports.runJobAnalysisResultRead({
      signedRequest,
      expectedApiOrigin: apiClient.origin,
      signal
    });
  } catch {
    return { status: "error", message: "The result could not be loaded." };
  }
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

export function resultViewerLoadFailure(): ResultViewerReadPreparation {
  return {
    status: "error",
    message: "Signed requests for this result could not be prepared. Retry, or open the workspace to check your credential."
  };
}

function stoppedPreparation(): ResultViewerReadPreparation {
  return { status: "error", message: "The result load was stopped." };
}
