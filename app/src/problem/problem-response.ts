import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isWellFormedUnicode } from "../protocol/unicode";

export type ApiProblem = {
  status: number;
  title: string;
  detail?: string;
  type?: string;
  requestId?: string;
};

export type ProblemResponseContractIssue =
  | "body"
  | "cache-control"
  | "content-type"
  | "request-id";

export type ProblemResponseEvidence = {
  problem: ApiProblem;
  contractIssues?: readonly ProblemResponseContractIssue[];
};

export function problemResponseEvidence(
  response: ProblemResponseEvidence
): ProblemResponseEvidence {
  return {
    problem: response.problem,
    ...(response.contractIssues === undefined
      ? {}
      : { contractIssues: response.contractIssues })
  };
}

export type DecodedProblemResponse = {
  problem: ApiProblem;
  source: "problem-json" | "fallback";
};

type ProblemJson = {
  code?: unknown;
  status?: unknown;
  title?: unknown;
  detail?: unknown;
  type?: unknown;
  request_id?: unknown;
  instance?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeProblemResponse(
  status: number,
  contentType: string | null,
  bodyText: string
): ApiProblem {
  return decodeProblemResponseEnvelope(status, contentType, bodyText).problem;
}

export function decodeProblemResponseEnvelope(
  status: number,
  contentType: string | null,
  bodyText: string
): DecodedProblemResponse {
  if (isProblemJsonContentType(contentType)) {
    try {
      const parsed = parseJsonWithUniqueObjectNames(bodyText);
      if (isRecord(parsed)) {
        const authoritative = isContractProblemJson(status, parsed);
        return {
          problem: authoritative
            ? problemFromJson(status, parsed)
            : fallbackProblem(status),
          source: authoritative ? "problem-json" : "fallback"
        };
      }
    } catch {
      return {
        problem: fallbackProblem(status),
        source: "fallback"
      };
    }
  }

  return {
    problem: fallbackProblem(status),
    source: "fallback"
  };
}

function isContractProblemJson(
  httpStatus: number,
  value: ProblemJson
): boolean {
  return (
    value.status === httpStatus &&
    isNonEmptyString(value.title) &&
    isNonEmptyString(value.type) &&
    isNonEmptyString(value.instance) &&
    optionalRequestId(value.request_id) !== undefined &&
    isOptionalNonEmptyString(value.detail) &&
    isOptionalNonEmptyString(value.code)
  );
}

function isOptionalNonEmptyString(value: unknown): boolean {
  return value === undefined || isNonEmptyString(value);
}

function isNonEmptyString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    isWellFormedUnicode(value) &&
    value.trim() !== ""
  );
}

function isProblemJsonContentType(contentType: string | null): boolean {
  return (
    contentType
      ?.split(";")[0]
      ?.trim()
      .toLowerCase() === "application/problem+json"
  );
}

function problemFromJson(status: number, problemJson: ProblemJson): ApiProblem {
  const problemStatus =
    typeof problemJson.status === "number" && isHttpStatus(problemJson.status)
      ? problemJson.status
      : status;
  const titleText =
    typeof problemJson.title === "string" ? problemJson.title.trim() : "";
  const title =
    titleText !== ""
      ? titleText
      : `HTTP ${problemStatus}`;
  const detail = optionalProblemText(problemJson.detail);
  const type = optionalProblemText(problemJson.type);
  const requestId = optionalRequestId(problemJson.request_id);

  return {
    status: problemStatus,
    title,
    ...(detail === undefined ? {} : { detail }),
    ...(type === undefined ? {} : { type }),
    ...(requestId === undefined ? {} : { requestId })
  };
}

function optionalRequestId(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !isWellFormedUnicode(value) ||
    value.trim() === "" ||
    value.length > 128
  ) {
    return undefined;
  }
  return value;
}

function isHttpStatus(value: number): boolean {
  return Number.isInteger(value) && value >= 100 && value <= 599;
}

function optionalProblemText(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function fallbackProblem(status: number): ApiProblem {
  return {
    status,
    title: `HTTP ${status}`
  };
}
