import {
  buildJobAnalysisResultReadPath,
  parseJobAnalysisResultReadRequestUrl
} from "../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobRef } from "../../api/job-ref";
import {
  USER_SIGNING_IMPORT_CONTRACT,
  type CredentialRef
} from "../../auth/user-signing-import-contract";

export type ResultViewerRoute = Readonly<{
  jobRef: JobRef;
  analysisResultRef: AnalysisResultRef;
  credentialRef: CredentialRef;
}>;

export function parseResultViewerRoute(
  location: Pick<Location, "hash" | "pathname" | "search">
): ResultViewerRoute | undefined {
  const apiPath = location.pathname.startsWith("/v1b/")
    ? `/v1/${location.pathname.slice("/v1b/".length)}`
    : undefined;
  const credentialRef = credentialRefFromHash(location.hash);
  if (apiPath === undefined || credentialRef === undefined) return undefined;
  try {
    const scope = parseJobAnalysisResultReadRequestUrl(
      `${window.location.origin}${apiPath}${location.search}`
    );
    return Object.freeze({ ...scope, credentialRef });
  } catch {
    return undefined;
  }
}

export function buildResultViewerHref(route: ResultViewerRoute): string {
  const apiPath = buildJobAnalysisResultReadPath(route);
  return `/v1b${apiPath.slice("/v1".length)}#credential=${route.credentialRef}`;
}

function credentialRefFromHash(hash: string): CredentialRef | undefined {
  const parameters = new URLSearchParams(hash.startsWith("#")
    ? hash.slice(1)
    : hash);
  const credentialRef = parameters.get("credential");
  return [...parameters.keys()].length === 1 &&
    credentialRef !== null &&
    USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(credentialRef)
      ? credentialRef
      : undefined;
}
