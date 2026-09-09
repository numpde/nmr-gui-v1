import { problemResponseEvidence, temporaryServiceExplanation, type ProblemResponseEvidence } from "./problem-response";
import type { SignedJsonFetchResult } from "./signed-fetch-transport";

export type SignedJsonMutationFailure = Readonly<{
  status: "rejected" | "unconfirmed";
  httpStatus?: number;
  evidence?: ProblemResponseEvidence;
  transportCause?: "timeout" | "network-error";
  message: string;
}>;

/** Classifies outcome certainty; each operation still owns whether retry is safe. */
export function signedJsonMutationFailure(
  result: SignedJsonFetchResult,
  isDefinitiveRejection: (status: number) => boolean
): SignedJsonMutationFailure {
  const httpStatus = "httpStatus" in result ? result.httpStatus : undefined;
  const rejected = result.kind === "problem" && isDefinitiveRejection(result.httpStatus);
  const explanation = temporaryServiceExplanation(httpStatus);
  const message = rejected
    ? `The API rejected the request (HTTP ${httpStatus}).`
    : httpStatus === undefined
      ? "No response confirmed the outcome. The API may have accepted the request."
      : `The API returned HTTP ${httpStatus} without a verifiable confirmation. The request may have been accepted.`;
  return {
    status: rejected ? "rejected" : "unconfirmed",
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(result.kind === "timeout" || result.kind === "network-error" ? { transportCause: result.kind } : {}),
    ...(result.kind === "problem" ? { evidence: problemResponseEvidence(result) } : {}),
    message: explanation === undefined ? message : `${message} ${explanation}`
  };
}
