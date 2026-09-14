/** Admits public Problem responses and preserves immutable diagnostic evidence. */
import { isMediaType } from "../protocol/media-type";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";
import { isWellFormedUnicode, utf8ByteLength } from "../protocol/unicode";

import { NMR_API_TOPOLOGY_HEADER_NAME } from "./nmr-api-topology-header";

import {
  readPublicStringExclusionContract,
  readPublicStringSchemaContract,
  readPublicStringShape,
  type PublicApiOperation,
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
  requestId: StringPattern;
  responses: readonly InlineProblemResponse[];
  informative: Readonly<{
    type: StringBounds;
    title: Utf8StringBounds;
    detail: DisallowedStringPattern;
  }>;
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

/** Keep transport decoding scoped to the exact operation being executed. */
export function createOperationProblemResponseContract(
  operation: PublicApiOperation
): ProblemResponseContract {
  const shape = readAdmittedProblemResponseShape(operation);
  return Object.freeze({
    cacheControl: shape.cacheControl,
    contentType: shape.contentType,
    isRequestId: (value: unknown): value is string =>
      isStringPattern(value, shape.requestId),
    decode: (
      status: number,
      contentType: string | null,
      bodyText: string
    ) => decodeProblemResponse(shape, status, contentType, bodyText)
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
export function isVerifiedProblemResponse(response: Pick<ProblemResponseEvidence, "problemSource" | "contractIssues">): boolean {
  return response.problemSource === "problem-json" && (response.contractIssues?.length ?? 0) === 0;
}

/** A refusal needs both admitted evidence and the operation's outcome contract. */
export function isVerifiedMutationRejection(
  response: Pick<ProblemResponseEvidence, "problemSource" | "contractIssues"> & { httpStatus: number },
  isDefinitiveRejection: (status: number) => boolean
): boolean {
  return isVerifiedProblemResponse(response) && isDefinitiveRejection(response.httpStatus);
}

export function problemSummary(problem: ApiProblem): string {
  const summary = problem.detail === undefined
    ? problem.title
    : `${problem.title}: ${problem.detail}`;
  const explanation = temporaryServiceExplanation(problem.status);
  if (explanation === undefined) return summary;
  const punctuation = /[.!?]$/.test(summary) ? "" : ".";
  return `${summary}${punctuation} ${explanation}`;
}

/** Read failures may recommend another attempt; mutation callers retain their own recovery instructions. */
export function readProblemSummary(response: Readonly<{ problem: ApiProblem; retryAfterMs?: number }>): string {
  const summary = problemSummary(response.problem);
  if (temporaryServiceExplanation(response.problem.status) === undefined) return summary;
  if (response.retryAfterMs !== undefined && response.retryAfterMs > 0) {
    return `${summary} Wait at least ${Math.ceil(response.retryAfterMs / 1000)} seconds before retrying.`;
  }
  return summary;
}

export function temporaryServiceExplanation(status: number | undefined): string | undefined {
  switch (status) {
    case 429: return "The service is limiting requests.";
    case 502: return "A service needed to handle the request returned an invalid response.";
    case 503: return "The service may be busy or a required service may be unavailable.";
    case 504: return "A service needed to handle the request did not respond in time.";
    default: return undefined;
  }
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
  upload_ref?: string;
};

type InformativeProblemJson = {
  status: number;
  title: string;
  type: string;
  detail?: string;
};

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
  return value.status === httpStatus &&
    isBoundedText(value.title, contract.informative.title) &&
    utf8ByteLength(value.title) <= contract.informative.title.maxUtf8Bytes &&
    isBoundedText(value.type, contract.informative.type) &&
    (!hasDetail || (
      contract.informative.detail.matches(value.detail) &&
      isWellFormedUnicode(value.detail) &&
      utf8ByteLength(value.detail) <= contract.informative.detail.maxUtf8Bytes
    ));
}

function isContractProblemJson(
  contract: AdmittedProblemResponseShape,
  httpStatus: number,
  value: Record<string, unknown>
): value is ContractProblemJson | ContractInputProblemJson {
  const response = contract.responses.find(
    (candidate) => candidate.status === httpStatus && candidate.type === value.type
  );
  if (response === undefined) return false;
  const inputProblem = response.detail !== undefined;
  const uploadRequired = typeof value.code === "string" && response.upload?.codes.includes(value.code) === true;
  if (
    !hasExactKeys(
      value,
      inputProblem
        ? ["code", "detail", "instance", "request_id", "status", "title", "type", ...(uploadRequired ? ["upload_ref"] : [])]
        : ["instance", "request_id", "status", "title", "type"]
    ) ||
    value.status !== httpStatus ||
    value.title !== response.title ||
    value.type !== response.type ||
    !isBoundedText(value.instance, response.instance) ||
    !isStringPattern(value.request_id, contract.requestId)
  ) {
    return false;
  }
  return !inputProblem || (
    (!uploadRequired || response.upload?.reference.matches(value.upload_ref) === true) &&
    typeof value.code === "string" &&
    response.codes.includes(value.code) &&
    (!response.fixedDetails?.has(value.code) || response.fixedDetails.get(value.code) === value.detail) &&
    response.detail?.matches(value.detail) === true &&
    isWellFormedUnicode(value.detail) &&
    utf8ByteLength(value.detail) <= response.detail.maxUtf8Bytes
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
    title: problemJson.title,
    type: problemJson.type,
    requestId: problemJson.request_id,
    ...("code" in problemJson
      ? { code: problemJson.code, detail: problemJson.detail,
        ...(problemJson.upload_ref === undefined ? {} : { uploadRef: problemJson.upload_ref }) }
      : {})
  });
}

function problemFromInformativeJson(
  status: number,
  problemJson: InformativeProblemJson
): ApiProblem {
  return Object.freeze({
    status,
    title: problemJson.title,
    type: problemJson.type,
    ...(problemJson.detail === undefined
      ? {}
      : { detail: problemJson.detail })
  });
}

function readAdmittedProblemResponseShape(
  operation: PublicApiOperation
): AdmittedProblemResponseShape {
  const admitted = !isRecord(operation.responses)
    ? [undefined]
    : Object.entries(operation.responses)
      .filter(([status]) => !/^2[0-9]{2}$/.test(status))
      .flatMap(([status, response]) => /^[45][0-9]{2}$/.test(status)
        ? readProblemResponseVariants(status, response)
        : [undefined]);
  if (admitted.length === 0 || admitted.some((item) => item === undefined)) {
    throw incompatibleProblemContract();
  }
  const responses = admitted.filter(
    (item): item is InlineProblemResponse => item !== undefined
  );
  const first = responses[0] as InlineProblemResponse;
  for (const response of responses.slice(1)) {
    requireSameStringBounds(first.instance, response.instance);
    requireSameStringPattern(first.requestId, response.requestId);
  }
  const input = responses.filter((response) => response.detail !== undefined);
  if (input.length === 0) throw incompatibleProblemContract();
  const firstInput = input[0] as InlineProblemResponse & {
    detail: DisallowedStringPattern;
  };
  for (const response of input.slice(1)) {
    if (response.detail === undefined) throw incompatibleProblemContract();
    requireSameUtf8StringBounds(firstInput.detail, response.detail);
    if (firstInput.detail.excludedPattern !== response.detail.excludedPattern) {
      throw incompatibleProblemContract();
    }
  }
  return {
    cacheControl: "no-store",
    contentType: "application/problem+json",
    requestId: first.requestId,
    responses: Object.freeze(responses),
    informative: Object.freeze({
      type: { minLength: 1, maxLength: 1024 },
      title: { minLength: 1, maxLength: 1024, maxUtf8Bytes: 1024 },
      detail: firstInput.detail
    })
  };
}

type InlineProblemResponse = Readonly<{
  status: number;
  type: string;
  title: string;
  requestId: StringPattern;
  instance: StringBounds;
  codes: readonly string[];
  detail?: DisallowedStringPattern;
  fixedDetails?: ReadonlyMap<string, string>;
  upload?: Readonly<{ codes: readonly string[]; reference: PublicStringSchemaContract }>;
}>;

/** Each alternative must retain its own type; status alone cannot select a meaning. */
function readProblemResponseVariants(
  status: string,
  value: unknown
): (InlineProblemResponse | undefined)[] {
  if (!isRecord(value) || !isRecord(value.content) ||
    !hasExactKeys(value.content, ["application/problem+json"])) return [undefined];
  const representation = value.content["application/problem+json"];
  if (!isRecord(representation) || !hasExactKeys(representation, ["schema"])) return [undefined];
  const schema = representation.schema;
  if (!isRecord(schema) || !hasExactKeys(schema, ["oneOf"])) {
    return [readInlineProblemResponse(status, value)];
  }
  if (!Array.isArray(schema.oneOf) || schema.oneOf.length === 0) return [undefined];
  const variants = schema.oneOf.map(branch => readInlineProblemResponse(status, {
    ...value,
    content: { "application/problem+json": { schema: branch } }
  }));
  if (new Set(variants.map(variant => variant?.type)).size !== variants.length) return [undefined];
  return variants;
}

function readInlineProblemResponse(
  statusText: string,
  value: unknown
): InlineProblemResponse | undefined {
  if (!/^[45][0-9]{2}$/.test(statusText) || !isRecord(value)) return undefined;
  const status = Number(statusText);
  const headers = value.headers;
  const content = value.content;
  if (
    !hasExactKeys(value, ["content", "description", "headers"]) ||
    typeof value.description !== "string" ||
    !isRecord(headers) ||
    !hasExactKeys(headers, [
      "Cache-Control",
      NMR_API_TOPOLOGY_HEADER_NAME,
      "X-Request-ID"
    ]) ||
    !isNoStoreHeader(headers["Cache-Control"]) ||
    !isRecord(headers["X-Request-ID"]) ||
    !isRecord(headers["X-Request-ID"].schema) ||
    !isRecord(content) ||
    !hasExactKeys(content, ["application/problem+json"])
  ) return undefined;
  const representation = content["application/problem+json"];
  const schema = isRecord(representation) ? representation.schema : undefined;
  if (
    !isRecord(representation) ||
    !hasExactKeys(representation, ["schema"]) ||
    !isRecord(schema) ||
    !hasExactKeys(schema, [
      "additionalProperties",
      "properties",
      "required",
      "type",
      ...("description" in schema ? ["description"] : []),
      ...("allOf" in schema ? ["allOf"] : []),
      ...("oneOf" in schema ? ["oneOf"] : [])
    ]) ||
    ("description" in schema && typeof schema.description !== "string") ||
    schema.additionalProperties !== false ||
    schema.type !== "object" ||
    !isRecord(schema.properties)
  ) return undefined;
  const properties = schema.properties;
  const input = "code" in properties || "detail" in properties;
  const keys = input
    ? ["type", "title", "status", "instance", "request_id", "code", "detail"]
    : ["type", "title", "status", "instance", "request_id"];
  if (
    !sameStringSet(schema.required, keys) ||
    !sameStringSet(Object.keys(properties), [...keys, ...("upload_ref" in properties ? ["upload_ref"] : [])]) ||
    !isRecord(properties.status) ||
    properties.status.const !== status ||
    readNonEmptyStringConst(properties.type) === undefined ||
    readNonEmptyStringConst(properties.title) === undefined
  ) return undefined;
  try {
    const requestId = requireStringPattern(
      (headers["X-Request-ID"] as Record<string, unknown>).schema
    );
    requireSameStringPattern(
      requestId,
      requireStringPattern(properties.request_id)
    );
    const instance = requireStringBounds(properties.instance);
    const type = readNonEmptyStringConst(properties.type);
    const title = readNonEmptyStringConst(properties.title);
    if (type === undefined || title === undefined) return undefined;
    if (!input) return "oneOf" in schema || "allOf" in schema || "upload_ref" in properties
      ? undefined : { status, type, title, requestId, instance, codes: [] };
    if (!isRecord(properties.code) || !Array.isArray(properties.code.enum)) {
      return undefined;
    }
    const codes = properties.code.enum;
    if (
      codes.length === 0 ||
      !codes.every((code) => typeof code === "string" && code.length > 0) ||
      new Set(codes).size !== codes.length
    ) return undefined;
    return {
      status,
      type,
      title,
      requestId,
      instance,
      detail: requireDisallowedStringPattern(properties.detail),
      ...readProblemCodeConstraints(schema.oneOf, codes),
      ...readProblemUploadConstraint(schema.allOf, properties.upload_ref, codes)
    };
  } catch {
    return undefined;
  }
}

/** The API identifies an affected Upload only for its declared selection causes. */
function readProblemUploadConstraint(
  value: unknown, reference: unknown, codes: readonly string[]
): Pick<InlineProblemResponse, "upload"> {
  if (value === undefined && reference === undefined) return {};
  if (!Array.isArray(value) || value.length !== 1) throw incompatibleProblemContract();
  const rule: unknown = value[0];
  if (!isRecord(rule) || !hasExactKeys(rule, ["if", "then", "else"]) ||
    !isRecord(rule.if) || !hasExactKeys(rule.if, ["properties"]) ||
    !isRecord(rule.if.properties) || !hasExactKeys(rule.if.properties, ["code"]) ||
    !isRecord(rule.if.properties.code) || !hasExactKeys(rule.if.properties.code, ["enum"]) ||
    !isRecord(rule.then) || !hasExactKeys(rule.then, ["required"]) || !sameStringSet(rule.then.required, ["upload_ref"]) ||
    !isRecord(rule.else) || !hasExactKeys(rule.else, ["not"]) || !isRecord(rule.else.not) ||
    !hasExactKeys(rule.else.not, ["required"]) || !sameStringSet(rule.else.not.required, ["upload_ref"])) throw incompatibleProblemContract();
  const selected = rule.if.properties.code.enum;
  if (!Array.isArray(selected) || selected.length === 0 ||
    !selected.every(code => typeof code === "string" && codes.includes(code)) ||
    new Set(selected).size !== selected.length) throw incompatibleProblemContract();
  return { upload: { codes: [...selected], reference: readPublicStringSchemaContract(reference, "Problem upload_ref") } };
}

/** Admit the contract's disjoint code partition without widening fixed explanations. */
function readProblemCodeConstraints(
  value: unknown,
  codes: readonly string[]
): Pick<InlineProblemResponse, "codes" | "fixedDetails"> {
  if (value === undefined) return { codes: [...codes] };
  if (!Array.isArray(value) || value.length === 0) throw incompatibleProblemContract();
  const admittedCodes: string[] = [];
  const fixed = new Map<string, string>();
  for (const branch of value) {
    if (!isRecord(branch) || !isRecord(branch.properties)) throw incompatibleProblemContract();
    const { code, detail } = branch.properties;
    if (!isRecord(code)) throw incompatibleProblemContract();
    if (hasExactKeys(branch, ["properties"]) &&
      hasExactKeys(branch.properties, ["code"]) && hasExactKeys(code, ["enum"]) &&
      Array.isArray(code.enum) && code.enum.length > 0 && code.enum.every(item => typeof item === "string")) {
      admittedCodes.push(...code.enum);
    } else if (hasExactKeys(branch, ["properties", "required"]) &&
      sameStringSet(branch.required, ["code", "detail"]) &&
      hasExactKeys(branch.properties, ["code", "detail"]) &&
      hasExactKeys(code, ["const"]) && isRecord(detail) && hasExactKeys(detail, ["const"])) {
      const fixedCode = readNonEmptyStringConst(code);
      const fixedDetail = readNonEmptyStringConst(detail);
      if (fixedCode === undefined || fixedDetail === undefined) throw incompatibleProblemContract();
      admittedCodes.push(fixedCode);
      fixed.set(fixedCode, fixedDetail);
    } else {
      throw incompatibleProblemContract();
    }
  }
  if (new Set(admittedCodes).size !== admittedCodes.length ||
    !admittedCodes.every(code => codes.includes(code))) throw incompatibleProblemContract();
  return { codes: admittedCodes, fixedDetails: fixed };
}

function isNoStoreHeader(value: unknown): boolean {
  return isRecord(value) &&
    isRecord(value.schema) &&
    hasExactKeys(value.schema, ["const", "type"]) &&
    value.schema.const === "no-store" &&
    value.schema.type === "string";
}

function readNonEmptyStringConst(value: unknown): string | undefined {
  return isRecord(value) &&
      typeof value.const === "string" &&
      value.const.length > 0
    ? value.const
    : undefined;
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

function incompatibleProblemContract(): Error {
  return new Error(
    "API contract Problem responses must keep their reviewed status-partitioned shapes."
  );
}
