import type { JobAnalysisResultReadSuccess } from "../../../api/job-analysis-result-read";

export type ResultPresentationSource = Readonly<Pick<
  JobAnalysisResultReadSuccess,
  | "analysisResultRef"
  | "resultSchemaId"
  | "resultFingerprint"
  | "canonicalResultBase64"
>>;

export function resultPresentationSource(
  response: JobAnalysisResultReadSuccess
): ResultPresentationSource {
  return Object.freeze({
    analysisResultRef: response.analysisResultRef,
    resultSchemaId: response.resultSchemaId,
    resultFingerprint: response.resultFingerprint,
    canonicalResultBase64: response.canonicalResultBase64
  });
}
