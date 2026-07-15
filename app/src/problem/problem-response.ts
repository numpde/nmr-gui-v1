import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isWellFormedUnicode } from "../protocol/unicode";

export type ApiProblem = {
  status: number;
  title: string;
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

type DecodedProblemResponse = {
  problem: ApiProblem;
  source: "problem-json" | "fallback";
};

type ContractProblemJson = {
  status: number;
  title: string;
  type: string;
  request_id: string;
  instance: string;
};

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
  value: Record<string, unknown>
): value is ContractProblemJson {
  return (
    hasExactKeys(value, [
      "instance",
      "request_id",
      "status",
      "title",
      "type"
    ]) &&
    value.status === httpStatus &&
    isNonEmptyString(value.title) &&
    isNonEmptyString(value.type) &&
    isNonEmptyString(value.instance) &&
    isRequestId(value.request_id)
  );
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

function problemFromJson(
  status: number,
  problemJson: ContractProblemJson
): ApiProblem {
  return {
    status,
    title: problemJson.title.trim(),
    type: problemJson.type.trim(),
    requestId: problemJson.request_id
  };
}

function isRequestId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    isWellFormedUnicode(value) &&
    value.trim() !== "" &&
    value.length <= 128
  );
}

function fallbackProblem(status: number): ApiProblem {
  return {
    status,
    title: `HTTP ${status}`
  };
}
