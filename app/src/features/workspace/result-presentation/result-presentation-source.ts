import type { AnalysisResultRef } from "../../../api/analysis-result-ref";
import type { JobAnalysisResultReadSuccess } from "../../../api/job-analysis-result-read";
import { parseCanonicalBase64, type CanonicalBase64 } from "../../../protocol/canonical-base64";
import type { ResultSchemaId } from "../../../api/result-schema-id";
import type { Sha256Fingerprint } from "../../../api/sha256-fingerprint";

export type ResultPresentationSource = Readonly<{
  analysisResultRef: AnalysisResultRef;
  resultSchemaId: ResultSchemaId;
  resultFingerprint: Sha256Fingerprint;
  canonicalResultBase64: CanonicalBase64;
}>;

export function resultPresentationSource(
  response: JobAnalysisResultReadSuccess
): ResultPresentationSource {
  const canonicalResultBase64 = parseCanonicalBase64(
    response.canonicalResultBase64.encoded
  );
  if (
    canonicalResultBase64 === undefined ||
    canonicalResultBase64.decodedByteLength !== response.resultByteLength
  ) {
    throw new Error(
      "AnalysisResult presentation source has inconsistent canonical result bytes."
    );
  }
  return Object.freeze({
    analysisResultRef: response.analysisResultRef,
    resultSchemaId: response.resultSchemaId,
    resultFingerprint: response.resultFingerprint,
    canonicalResultBase64: Object.freeze({ ...canonicalResultBase64 }) as CanonicalBase64
  });
}
