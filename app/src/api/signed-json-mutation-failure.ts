import { isVerifiedMutationRejection, isVerifiedProblemResponse, problemSummary, problemResponseEvidence, type ProblemResponseEvidence } from "./problem-response";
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
  isDefinitiveRejection: (status: number) => boolean,
  operation: string
): SignedJsonMutationFailure {
  const httpStatus = "httpStatus" in result ? result.httpStatus : undefined;
  const verifiedProblem = result.kind === "problem" && isVerifiedProblemResponse(result);
  const rejected = result.kind === "problem" && isVerifiedMutationRejection(result, isDefinitiveRejection);
  const explanation = result.kind !== "problem" || result.problemSource === "fallback" ? undefined
    : verifiedProblem ? problemSummary(result.problem)
    : `Unverified response explanation: ${problemSummary(result.problem)}`;
  const observation = result.kind === "timeout" ? "The request timed out."
    : result.kind === "network-error" ? "The network request failed."
    : httpStatus === undefined ? "No response confirmed the outcome."
    : `The API returned HTTP ${httpStatus} without a verifiable confirmation.`;
  const message = rejected ? `${operation} was rejected.`
    : `${operation} is unconfirmed. ${observation} The API may have accepted the request.`;
  return {
    status: rejected ? "rejected" : "unconfirmed",
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(result.kind === "timeout" || result.kind === "network-error" ? { transportCause: result.kind } : {}),
    ...(result.kind === "problem" ? { evidence: problemResponseEvidence(result) } : {}),
    message: explanation === undefined ? message : `${message} ${explanation}`
  };
}
