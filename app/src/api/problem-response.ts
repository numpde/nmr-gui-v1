/** Decodes operation-scoped Problem responses while preserving diagnostic evidence. */
import { isMediaType } from "../protocol/media-type";
import { isRecord } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isWellFormedUnicode, utf8ByteLength } from "../protocol/unicode";
import { rootContract } from "../generated/nmr-api/root-contract";
import { validateProblemRequestId } from "../generated/nmr-api/validator-validateProblemRequestId.js";
import { httpStatusLabel } from "../diagnostics/http-status-presentation";

export type GeneratedProblemResponse = Readonly<{
  status: number;
  validate: (value: unknown) => boolean;
}>;

export type ProblemResponseContract = Readonly<{
  cacheControl: "no-store";
  contentType: "application/problem+json";
  isRequestId: (value: unknown) => value is string;
  decode: (
    status: number,
    contentType: string | null,
    bodyText: string
  ) => DecodedProblemResponse;
}>;

export type ApiProblem = Readonly<{
  status: number;
  title: string;
  type?: string;
  requestId?: string;
  code?: string;
  detail?: string;
  uploadRef?: string;
}>;

export type ProblemResponseContractIssue =
  | "body"
  | "cache-control"
  | "content-type"
  | "nmr-api-topology"
  | "request-id";

export type ProblemResponseEvidence = Readonly<{
  problem: ApiProblem;
  problemSource: DecodedProblemResponse["source"];
  retryAfterMs?: number;
  contractIssues?: readonly ProblemResponseContractIssue[];
}>;

type DecodedProblemResponse = Readonly<{
  problem: ApiProblem;
  source: "problem-json" | "informative-problem-json" | "fallback";
}>;

const PROBLEM_CONTENT_TYPE = rootContract.problem.contentType;
const PROBLEM_CACHE_CONTROL = rootContract.problem.cacheControl;
const DETAIL_EXCLUSION = new RegExp(rootContract.problem.detail.not.pattern, "u");

/** Bind exact generated Problem validators to the operation being executed. */
export function createOperationProblemResponseContract(
  responses: readonly GeneratedProblemResponse[]
): ProblemResponseContract {
  return Object.freeze({
    cacheControl: PROBLEM_CACHE_CONTROL,
    contentType: PROBLEM_CONTENT_TYPE,
    isRequestId: validateProblemRequestId,
    decode: (status, contentType, bodyText) =>
      decodeProblemResponse(responses, status, contentType, bodyText)
  });
}

/** Snapshot the problem and any contract drift reported by the transport. */
export function problemResponseEvidence(
  response: ProblemResponseEvidence
): ProblemResponseEvidence {
  return Object.freeze({
    problem: Object.freeze({ ...response.problem }),
    problemSource: response.problemSource,
    ...(response.retryAfterMs === undefined ? {} : { retryAfterMs: response.retryAfterMs }),
    ...(response.contractIssues === undefined
      ? {}
      : { contractIssues: Object.freeze([...response.contractIssues]) })
  });
}

/** Informative bodies can aid diagnosis, but only admitted operation evidence proves rejection. */
export function isVerifiedProblemResponse(
  response: Pick<ProblemResponseEvidence, "problemSource" | "contractIssues">
): boolean {
  return response.problemSource === "problem-json" &&
    (response.contractIssues?.length ?? 0) === 0;
}

/** A refusal needs both admitted evidence and the operation's outcome contract. */
export function isVerifiedMutationRejection(
  response: Pick<ProblemResponseEvidence, "problemSource" | "contractIssues"> & {
    httpStatus: number;
  },
  isDefinitiveRejection: (status: number) => boolean
): boolean {
  return isVerifiedProblemResponse(response) &&
    isDefinitiveRejection(response.httpStatus);
}

/** Report the disclosed cause without inferring a second cause from its HTTP status. */
export function problemSummary(problem: ApiProblem): string {
  return problem.detail === undefined
    ? problem.title
    : `${problem.title}: ${problem.detail}`;
}

/** Preserve decoded diagnostics without promoting unverified explanations into outcome evidence. */
export function problemResponseSummary(
  response: ProblemResponseEvidence
): string | undefined {
  if (response.problemSource === "fallback") return undefined;
  const summary = problemSummary(response.problem);
  return isVerifiedProblemResponse(response)
    ? summary
    : `Unverified response explanation: ${summary}`;
}

/** Read failures may recommend another attempt; mutation callers retain their own recovery instructions. */
export function readProblemSummary(
  response: Readonly<{ problem: ApiProblem; retryAfterMs?: number }>
): string {
  const summary = problemSummary(response.problem);
  if (response.retryAfterMs !== undefined && response.retryAfterMs > 0) {
    const punctuation = /[.!?]$/.test(summary) ? "" : ".";
    return `${summary}${punctuation} Wait at least ${Math.ceil(response.retryAfterMs / 1000)} seconds before retrying.`;
  }
  return summary;
}

/** Represent a status-only failure when no trustworthy Problem body is available. */
export function httpStatusProblem(status: number): ApiProblem {
  return Object.freeze({ status, title: httpStatusLabel(status) });
}

function decodeProblemResponse(
  responses: readonly GeneratedProblemResponse[],
  status: number,
  contentType: string | null,
  bodyText: string
): DecodedProblemResponse {
  if (isMediaType(contentType, PROBLEM_CONTENT_TYPE)) {
    const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
    if (parsed.ok && isRecord(parsed.value)) {
      const response = responses.find((candidate) => candidate.status === status);
      if (response?.validate(parsed.value) === true) {
        return Object.freeze({
          problem: problemFromContractJson(status, parsed.value),
          source: "problem-json"
        });
      }
      if (isInformativeProblemJson(status, parsed.value)) {
        return Object.freeze({
          problem: problemFromInformativeJson(status, parsed.value),
          source: "informative-problem-json"
        });
      }
    }
  }
  return Object.freeze({
    problem: httpStatusProblem(status),
    source: "fallback"
  });
}

function problemFromContractJson(
  status: number,
  value: Record<string, unknown>
): ApiProblem {
  return Object.freeze({
    status,
    title: value.title as string,
    type: value.type as string,
    requestId: value.request_id as string,
    ...(typeof value.code === "string" ? { code: value.code } : {}),
    ...(typeof value.detail === "string" ? { detail: value.detail } : {}),
    ...(typeof value.upload_ref === "string"
      ? { uploadRef: value.upload_ref }
      : {})
  });
}

function isInformativeProblemJson(
  httpStatus: number,
  value: Record<string, unknown>
): value is Record<"status" | "title" | "type", unknown> &
  Readonly<{ status: number; title: string; type: string; detail?: string }> {
  return value.status === httpStatus &&
    isInformativeText(value.title) &&
    isInformativeText(value.type) &&
    (value.detail === undefined || isInformativeDetail(value.detail));
}

function isInformativeText(value: unknown): value is string {
  return typeof value === "string" &&
    isWellFormedUnicode(value) &&
    value.trim() !== "" &&
    [...value].length <= 1024 &&
    utf8ByteLength(value) <= 1024;
}

function isInformativeDetail(value: unknown): value is string {
  const detail = rootContract.problem.detail;
  return typeof value === "string" &&
    isWellFormedUnicode(value) &&
    [...value].length >= detail.minLength &&
    [...value].length <= detail.maxLength &&
    utf8ByteLength(value) <= detail["x-nmr-max-utf8-bytes"] &&
    !DETAIL_EXCLUSION.test(value);
}

function problemFromInformativeJson(
  status: number,
  value: Readonly<{ title: string; type: string; detail?: string }>
): ApiProblem {
  return Object.freeze({
    status,
    title: value.title,
    type: value.type,
    ...(value.detail === undefined ? {} : { detail: value.detail })
  });
}
