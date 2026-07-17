import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isWellFormedUnicode } from "../protocol/unicode";
import { isProblemRequestId } from "./problem-request-id";

export const PROBLEM_TYPE_MAX_LENGTH = 256;
export const PROBLEM_TITLE_MAX_LENGTH = 256;
export const PROBLEM_TITLE_MAX_UTF8_BYTES = 256;
export const PROBLEM_INSTANCE_MAX_LENGTH = 404;
export const INPUT_PROBLEM_CODE_MAX_LENGTH = 128;
export const INPUT_PROBLEM_CODE_PATTERN =
  "^[a-z0-9]+(?:_[a-z0-9]+)*(?![\\s\\S])";
export const INPUT_PROBLEM_DETAIL_MAX_LENGTH = 1024;
export const INPUT_PROBLEM_DETAIL_MAX_UTF8_BYTES = 1024;
export const INPUT_PROBLEM_DETAIL_DISALLOWED_PATTERN =
  "^[\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u202f\\u205f\\u3000]|" +
  "[\\u0020\\u00a0\\u1680\\u2000-\\u200a\\u202f\\u205f\\u3000](?![\\s\\S])|" +
  "[\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u061c\\u200b-\\u200f" +
  "\\u2028-\\u202e\\u2060-\\u206f\\ud800-\\udfff\\ufeff\\ufff9-\\ufffb]";
export const INPUT_PROBLEM_HTTP_STATUSES = [400, 413, 414, 431] as const;

const INPUT_PROBLEM_CODE_RE = new RegExp(INPUT_PROBLEM_CODE_PATTERN);
const INPUT_PROBLEM_DETAIL_DISALLOWED_RE = new RegExp(
  INPUT_PROBLEM_DETAIL_DISALLOWED_PATTERN
);

export type ApiProblem = {
  status: number;
  title: string;
  type?: string;
  requestId?: string;
  code?: string;
  detail?: string;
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

export function problemSummary(problem: ApiProblem): string {
  return problem.detail === undefined
    ? problem.title
    : `${problem.title}: ${problem.detail}`;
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

type ContractInputProblemJson = ContractProblemJson & {
  code: string;
  detail: string;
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
): value is ContractProblemJson | ContractInputProblemJson {
  const inputProblem = isInputProblemStatus(httpStatus);
  if (
    !hasExactKeys(
      value,
      inputProblem
        ? ["code", "detail", "instance", "request_id", "status", "title", "type"]
        : ["instance", "request_id", "status", "title", "type"]
    ) ||
    value.status !== httpStatus ||
    !isBoundedText(value.title, PROBLEM_TITLE_MAX_LENGTH) ||
    utf8ByteLength(value.title) > PROBLEM_TITLE_MAX_UTF8_BYTES ||
    !isBoundedText(value.type, PROBLEM_TYPE_MAX_LENGTH) ||
    !isBoundedText(value.instance, PROBLEM_INSTANCE_MAX_LENGTH) ||
    !isProblemRequestId(value.request_id)
  ) {
    return false;
  }
  return !inputProblem || (
    typeof value.code === "string" &&
    value.code.length <= INPUT_PROBLEM_CODE_MAX_LENGTH &&
    INPUT_PROBLEM_CODE_RE.test(value.code) &&
    typeof value.detail === "string" &&
    isWellFormedUnicode(value.detail) &&
    unicodeLength(value.detail) <= INPUT_PROBLEM_DETAIL_MAX_LENGTH &&
    utf8ByteLength(value.detail) <= INPUT_PROBLEM_DETAIL_MAX_UTF8_BYTES &&
    !INPUT_PROBLEM_DETAIL_DISALLOWED_RE.test(value.detail)
  );
}

function isBoundedText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    isWellFormedUnicode(value) &&
    unicodeLength(value) <= maxLength &&
    value.trim() !== ""
  );
}

function isInputProblemStatus(
  status: number
): status is (typeof INPUT_PROBLEM_HTTP_STATUSES)[number] {
  return INPUT_PROBLEM_HTTP_STATUSES.some((candidate) => candidate === status);
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function unicodeLength(value: string): number {
  return [...value].length;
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
  problemJson: ContractProblemJson | ContractInputProblemJson
): ApiProblem {
  return {
    status,
    title: problemJson.title.trim(),
    type: problemJson.type.trim(),
    requestId: problemJson.request_id,
    ...("code" in problemJson
      ? { code: problemJson.code, detail: problemJson.detail }
      : {})
  };
}

function fallbackProblem(status: number): ApiProblem {
  return {
    status,
    title: `HTTP ${status}`
  };
}
