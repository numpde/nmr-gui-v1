/** Admits public Problem responses and preserves immutable diagnostic evidence. */
import { isMediaType } from "../protocol/media-type";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isWellFormedUnicode, utf8ByteLength } from "../protocol/unicode";

import {
  PUBLIC_CONTRACT_SOURCE,
  readPublicStringExclusionContract,
  readPublicStringSchemaContract,
  readPublicStringShape,
  type PublicContractSource,
  type PublicStringExclusionContract,
  type PublicStringSchemaContract
} from "./public-contract-source";

type StringBounds = Readonly<{
  minLength: number;
  maxLength: number;
}>;

type StringPattern = StringBounds & PublicStringSchemaContract;

type Utf8StringBounds = StringBounds & Readonly<{
  maxUtf8Bytes: number;
}>;

type DisallowedStringPattern =
  Utf8StringBounds & PublicStringExclusionContract;

type AdmittedProblemResponseShape = Readonly<{
  cacheControl: "no-store";
  contentType: "application/problem+json";
  standardResponseRef: string;
  inputResponseRef: string;
  requestId: StringPattern;
  type: StringBounds;
  title: Utf8StringBounds;
  instance: StringBounds;
  standardStatus: Readonly<{
    minimum: number;
    maximum: number;
  }>;
  inputStatuses: readonly number[];
  code: StringPattern;
  detail: DisallowedStringPattern;
}>;

export type ProblemResponseContract = Readonly<{
  cacheControl: "no-store";
  contentType: "application/problem+json";
  expectedResponseRef: (status: string) => string | undefined;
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
}>;

export type ProblemResponseContractIssue =
  | "body"
  | "cache-control"
  | "content-type"
  | "request-id";

export type ProblemResponseEvidence = Readonly<{
  problem: ApiProblem;
  problemSource?: DecodedProblemResponse["source"];
  contractIssues?: readonly ProblemResponseContractIssue[];
}>;

export function createProblemResponseContract(
  source: PublicContractSource
): ProblemResponseContract {
  const shape = readAdmittedProblemResponseShape(source);
  return Object.freeze({
    cacheControl: shape.cacheControl,
    contentType: shape.contentType,
    expectedResponseRef: (status: string) => {
      if (status === "default") return shape.standardResponseRef;
      if (!/^[1-5][0-9]{2}$/.test(status)) return undefined;
      return shape.inputStatuses.includes(Number(status))
        ? shape.inputResponseRef
        : shape.standardResponseRef;
    },
    isRequestId: (value: unknown): value is string =>
      isStringPattern(value, shape.requestId),
    decode: (
      status: number,
      contentType: string | null,
      bodyText: string
    ) => decodeProblemResponse(shape, status, contentType, bodyText)
  });
}

const PROBLEM_RESPONSE_CONTRACT = createProblemResponseContract(
  PUBLIC_CONTRACT_SOURCE
);

export function getProblemResponseContract(): ProblemResponseContract {
  return PROBLEM_RESPONSE_CONTRACT;
}

/** Snapshot the problem and any contract drift reported by the transport. */
export function problemResponseEvidence(
  response: ProblemResponseEvidence
): ProblemResponseEvidence {
  return Object.freeze({
    problem: Object.freeze({ ...response.problem }),
    ...(response.problemSource === undefined
      ? {}
      : { problemSource: response.problemSource }),
    ...(response.contractIssues === undefined
      ? {}
      : { contractIssues: Object.freeze([...response.contractIssues]) })
  });
}

export function problemSummary(problem: ApiProblem): string {
  return problem.detail === undefined
    ? problem.title
    : `${problem.title}: ${problem.detail}`;
}

/** Represent a status-only failure when no trustworthy Problem body is available. */
export function httpStatusProblem(status: number): ApiProblem {
  return Object.freeze({
    status,
    title: `HTTP ${status}`
  });
}

type DecodedProblemResponse = Readonly<{
  problem: ApiProblem;
  source: "problem-json" | "informative-problem-json" | "fallback";
}>;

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

type InformativeProblemJson = {
  status: number;
  title: string;
  type: string;
  detail?: string;
};

/** Decode authoritative or informative Problem JSON, falling back to status only. */
export function decodeProblemResponseEnvelope(
  status: number,
  contentType: string | null,
  bodyText: string
): DecodedProblemResponse {
  return getProblemResponseContract().decode(status, contentType, bodyText);
}

function decodeProblemResponse(
  shape: AdmittedProblemResponseShape,
  status: number,
  contentType: string | null,
  bodyText: string
): DecodedProblemResponse {
  if (isMediaType(contentType, shape.contentType)) {
    const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
    if (parsed.ok && isRecord(parsed.value)) {
      if (isContractProblemJson(shape, status, parsed.value)) {
        return Object.freeze({
          problem: problemFromJson(status, parsed.value),
          source: "problem-json"
        });
      }
      if (isInformativeProblemJson(shape, status, parsed.value)) {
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

function isInformativeProblemJson(
  contract: AdmittedProblemResponseShape,
  httpStatus: number,
  value: Record<string, unknown>
): value is InformativeProblemJson {
  const hasDetail = value.detail !== undefined;
  return hasExactKeys(
    value,
    hasDetail ? ["detail", "status", "title", "type"] : ["status", "title", "type"]
  ) &&
    value.status === httpStatus &&
    isBoundedText(value.title, contract.title) &&
    utf8ByteLength(value.title) <= contract.title.maxUtf8Bytes &&
    isBoundedText(value.type, contract.type) &&
    (!hasDetail || (
      contract.detail.matches(value.detail) &&
      isWellFormedUnicode(value.detail) &&
      utf8ByteLength(value.detail) <= contract.detail.maxUtf8Bytes
    ));
}

function isContractProblemJson(
  contract: AdmittedProblemResponseShape,
  httpStatus: number,
  value: Record<string, unknown>
): value is ContractProblemJson | ContractInputProblemJson {
  const inputProblem = contract.inputStatuses.includes(httpStatus);
  if (
    !hasExactKeys(
      value,
      inputProblem
        ? ["code", "detail", "instance", "request_id", "status", "title", "type"]
        : ["instance", "request_id", "status", "title", "type"]
    ) ||
    value.status !== httpStatus ||
    (!inputProblem &&
      (httpStatus < contract.standardStatus.minimum ||
        httpStatus > contract.standardStatus.maximum)) ||
    !isBoundedText(value.title, contract.title) ||
    utf8ByteLength(value.title) > contract.title.maxUtf8Bytes ||
    !isBoundedText(value.type, contract.type) ||
    !isBoundedText(value.instance, contract.instance) ||
    !isStringPattern(value.request_id, contract.requestId)
  ) {
    return false;
  }
  return !inputProblem || (
    isStringPattern(value.code, contract.code) &&
    contract.detail.matches(value.detail) &&
    isWellFormedUnicode(value.detail) &&
    utf8ByteLength(value.detail) <= contract.detail.maxUtf8Bytes
  );
}

function isBoundedText(value: unknown, bounds: StringBounds): value is string {
  if (typeof value !== "string" || !isWellFormedUnicode(value)) return false;
  const length = [...value].length;
  return (
    length >= bounds.minLength &&
    length <= bounds.maxLength &&
    value.trim() !== ""
  );
}

function isStringPattern(value: unknown, rule: StringPattern): value is string {
  return rule.matches(value);
}

function problemFromJson(
  status: number,
  problemJson: ContractProblemJson | ContractInputProblemJson
): ApiProblem {
  return Object.freeze({
    status,
    title: problemJson.title.trim(),
    type: problemJson.type.trim(),
    requestId: problemJson.request_id,
    ...("code" in problemJson
      ? { code: problemJson.code, detail: problemJson.detail }
      : {})
  });
}

function problemFromInformativeJson(
  status: number,
  problemJson: InformativeProblemJson
): ApiProblem {
  return Object.freeze({
    status,
    title: problemJson.title.trim(),
    type: problemJson.type.trim(),
    ...(problemJson.detail === undefined
      ? {}
      : { detail: problemJson.detail })
  });
}

function readAdmittedProblemResponseShape(
  source: PublicContractSource
): AdmittedProblemResponseShape {
  const standardResponse = requireProblemResponseComponent(
    source,
    "ProblemResponse",
    "ProblemDetailsV1"
  );
  const inputResponse = requireProblemResponseComponent(
    source,
    "InputProblemResponse",
    "InputProblemDetailsV1"
  );
  const standardProperties = requireClosedProblemSchema(
    source,
    "ProblemDetailsV1",
    ["type", "title", "status", "instance", "request_id"]
  );
  const inputProperties = requireClosedProblemSchema(
    source,
    "InputProblemDetailsV1",
    ["type", "title", "status", "instance", "request_id", "code", "detail"]
  );

  const type = requireStringBounds(standardProperties.type);
  const title = requireUtf8StringBounds(standardProperties.title);
  const instance = requireStringBounds(standardProperties.instance);
  const requestId = requireStringPattern(standardProperties.request_id);
  requireSameStringBounds(type, requireStringBounds(inputProperties.type));
  requireSameUtf8StringBounds(
    title,
    requireUtf8StringBounds(inputProperties.title)
  );
  requireSameStringBounds(
    instance,
    requireStringBounds(inputProperties.instance)
  );
  requireSameStringPattern(
    requestId,
    requireStringPattern(inputProperties.request_id)
  );
  requireSameResponseBoundary(standardResponse, inputResponse);
  requireSameStringPattern(requestId, standardResponse.requestId);

  const standardStatus = requireStandardProblemStatus(
    standardProperties.status
  );
  const inputStatuses = requireInputProblemStatuses(inputProperties.status);
  if (
    !sameNumberArray(standardStatus.excludedStatuses, inputStatuses) ||
    inputStatuses.some(
      (status) =>
        status < standardStatus.minimum || status > standardStatus.maximum
    )
  ) {
    throw incompatibleProblemContract();
  }

  return {
    cacheControl: standardResponse.cacheControl,
    contentType: standardResponse.contentType,
    standardResponseRef: "#/components/responses/ProblemResponse",
    inputResponseRef: "#/components/responses/InputProblemResponse",
    requestId,
    type,
    title,
    instance,
    standardStatus: {
      minimum: standardStatus.minimum,
      maximum: standardStatus.maximum
    },
    inputStatuses: Object.freeze([...inputStatuses]),
    code: requireStringPattern(inputProperties.code),
    detail: requireDisallowedStringPattern(inputProperties.detail)
  };
}

type ProblemResponseBoundary = Readonly<{
  cacheControl: "no-store";
  contentType: "application/problem+json";
  requestId: StringPattern;
}>;

function requireProblemResponseComponent(
  source: PublicContractSource,
  responseName: string,
  schemaName: string
): ProblemResponseBoundary {
  const response = source.getResponse(responseName);
  const headers = response?.headers;
  const cacheControl = isRecord(headers) ? headers["Cache-Control"] : undefined;
  const requestId = isRecord(headers) ? headers["X-Request-ID"] : undefined;
  const content = response?.content;
  if (
    response === undefined ||
    !hasExactKeys(response, ["content", "description", "headers"]) ||
    typeof response.description !== "string" ||
    !isRecord(headers) ||
    !hasExactKeys(headers, ["Cache-Control", "X-Request-ID"]) ||
    !isRecord(cacheControl) ||
    !isRecord(cacheControl.schema) ||
    !hasExactKeys(cacheControl.schema, ["const", "type"]) ||
    cacheControl.schema.type !== "string" ||
    cacheControl.schema.const !== "no-store" ||
    !isRecord(requestId) ||
    !isRecord(requestId.schema) ||
    !isRecord(content) ||
    Object.keys(content).length !== 1
  ) {
    throw incompatibleProblemContract();
  }
  const contentEntry = Object.entries(content)[0];
  if (contentEntry === undefined) throw incompatibleProblemContract();
  const [contentType, representation] = contentEntry;
  if (
    contentType !== "application/problem+json" ||
    !isRecord(representation) ||
    !hasExactKeys(representation, ["schema"]) ||
    !isRecord(representation.schema) ||
    !hasExactKeys(representation.schema, ["$ref"]) ||
    representation.schema.$ref !== `#/components/schemas/${schemaName}`
  ) {
    throw incompatibleProblemContract();
  }
  return {
    cacheControl: cacheControl.schema.const,
    contentType,
    requestId: requireStringPattern(requestId.schema)
  };
}

function requireClosedProblemSchema(
  source: PublicContractSource,
  schemaName: string,
  keys: readonly string[]
): Record<string, unknown> {
  const schema = source.getSchema(schemaName);
  if (
    schema === undefined ||
    !hasExactKeys(schema, [
      "additionalProperties",
      "properties",
      "required",
      "type"
    ]) ||
    schema.type !== "object" ||
    schema.additionalProperties !== false ||
    !sameStringSet(schema.required, keys) ||
    !isRecord(schema.properties) ||
    !sameStringSet(Object.keys(schema.properties), keys)
  ) {
    throw incompatibleProblemContract();
  }
  return schema.properties;
}

function requireStringBounds(value: unknown): StringBounds {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["maxLength", "minLength", "type"])
  ) {
    throw incompatibleProblemContract();
  }
  try {
    const shape = readPublicStringShape(value, "Problem string field");
    if (
      !isPositiveInteger(shape.minLength) ||
      !isPositiveInteger(shape.maxLength)
    ) {
      throw incompatibleProblemContract();
    }
    return { minLength: shape.minLength, maxLength: shape.maxLength };
  } catch {
    throw incompatibleProblemContract();
  }
}

function requireUtf8StringBounds(value: unknown): Utf8StringBounds {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "maxLength",
      "minLength",
      "type",
      "x-nmr-max-utf8-bytes"
    ]) ||
    !isPositiveInteger(value["x-nmr-max-utf8-bytes"])
  ) {
    throw incompatibleProblemContract();
  }
  const bounds = requireStringBounds({
    type: value.type,
    minLength: value.minLength,
    maxLength: value.maxLength
  });
  return {
    ...bounds,
    maxUtf8Bytes: value["x-nmr-max-utf8-bytes"]
  };
}

function requireStringPattern(value: unknown): StringPattern {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["maxLength", "minLength", "pattern", "type"]) ||
    typeof value.pattern !== "string"
  ) {
    throw incompatibleProblemContract();
  }
  const bounds = requireStringBounds({
    type: value.type,
    minLength: value.minLength,
    maxLength: value.maxLength
  });
  try {
    return {
      ...readPublicStringSchemaContract(value, "Problem string field"),
      ...bounds
    };
  } catch {
    throw incompatibleProblemContract();
  }
}

function requireDisallowedStringPattern(
  value: unknown
): DisallowedStringPattern {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "maxLength",
      "minLength",
      "not",
      "type",
      "x-nmr-max-utf8-bytes"
    ]) ||
    !isRecord(value.not) ||
    !hasExactKeys(value.not, ["pattern"]) ||
    typeof value.not.pattern !== "string"
  ) {
    throw incompatibleProblemContract();
  }
  const bounds = requireUtf8StringBounds({
    type: value.type,
    minLength: value.minLength,
    maxLength: value.maxLength,
    "x-nmr-max-utf8-bytes": value["x-nmr-max-utf8-bytes"]
  });
  try {
    return {
      ...readPublicStringExclusionContract(value, "Problem detail field"),
      ...bounds
    };
  } catch {
    throw incompatibleProblemContract();
  }
}

function requireStandardProblemStatus(value: unknown): {
  minimum: number;
  maximum: number;
  excludedStatuses: readonly number[];
} {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["maximum", "minimum", "not", "type"]) ||
    value.type !== "integer" ||
    !isHttpStatus(value.minimum) ||
    !isHttpStatus(value.maximum) ||
    value.minimum > value.maximum ||
    !isRecord(value.not) ||
    !hasExactKeys(value.not, ["enum"])
  ) {
    throw incompatibleProblemContract();
  }
  return {
    minimum: value.minimum,
    maximum: value.maximum,
    excludedStatuses: requireUniqueHttpStatuses(value.not.enum)
  };
}

function requireInputProblemStatuses(value: unknown): readonly number[] {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["enum", "type"]) ||
    value.type !== "integer"
  ) {
    throw incompatibleProblemContract();
  }
  return requireUniqueHttpStatuses(value.enum);
}

function requireUniqueHttpStatuses(value: unknown): readonly number[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every(isHttpStatus) ||
    new Set(value).size !== value.length
  ) {
    throw incompatibleProblemContract();
  }
  return [...value];
}

function requireSameResponseBoundary(
  left: ProblemResponseBoundary,
  right: ProblemResponseBoundary
): void {
  if (
    left.cacheControl !== right.cacheControl ||
    left.contentType !== right.contentType
  ) {
    throw incompatibleProblemContract();
  }
  requireSameStringPattern(left.requestId, right.requestId);
}

function requireSameStringBounds(left: StringBounds, right: StringBounds): void {
  if (
    left.minLength !== right.minLength ||
    left.maxLength !== right.maxLength
  ) throw incompatibleProblemContract();
}

function requireSameUtf8StringBounds(
  left: Utf8StringBounds,
  right: Utf8StringBounds
): void {
  requireSameStringBounds(left, right);
  if (left.maxUtf8Bytes !== right.maxUtf8Bytes) {
    throw incompatibleProblemContract();
  }
}

function requireSameStringPattern(left: StringPattern, right: StringPattern): void {
  requireSameStringBounds(left, right);
  if (left.pattern !== right.pattern) throw incompatibleProblemContract();
}

function sameNumberArray(left: readonly number[], right: readonly number[]) {
  return left.length === right.length &&
    left.every((value, index) => value === right[index]);
}

function sameStringSet(value: unknown, expected: readonly string[]): boolean {
  return Array.isArray(value) &&
    value.length === expected.length &&
    value.every((item) => typeof item === "string") &&
    new Set(value).size === value.length &&
    expected.every((item) => value.includes(item));
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isHttpStatus(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 100 &&
    value <= 599;
}

function incompatibleProblemContract(): Error {
  return new Error(
    "API contract Problem responses must keep their reviewed status-partitioned shapes."
  );
}
