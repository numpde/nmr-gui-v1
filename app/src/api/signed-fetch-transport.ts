/** Executes signed requests while owning response limits, policy, and cancellation. */
import { retryAfterMilliseconds } from "./retry-after";
import { isMediaType } from "../protocol/media-type";
import {
  requireNmrSignedRequestMethod,
  type NmrSignedRequestMethod
} from "../protocol/nmr-signed-request-method";
import {
  requireRfc9421SignedRequest,
  type Rfc9421SignedRequest
} from "../auth/rfc9421-signing";

import {
  httpStatusProblem,
  type ApiProblem,
  type ProblemResponseContract,
  type ProblemResponseContractIssue
} from "./problem-response";
import {
  NMR_API_TOPOLOGY_HEADER_NAME,
  type NmrApiTopologyResponseContract
} from "./nmr-api-topology-header";

type SignedFetchRequestBase<
  Method extends NmrSignedRequestMethod,
  Body extends string | undefined
> = Readonly<{
  signedRequest: Rfc9421SignedRequest<Method, Body>;
  expectedApiOrigin: string;
  signal: AbortSignal;
}>;

export type SignedGetRequest = SignedFetchRequestBase<"GET", undefined>;
export type SignedDeleteRequest = SignedFetchRequestBase<"DELETE", undefined>;
export type SignedBodylessPutRequest = SignedFetchRequestBase<"PUT", undefined>;
export type SignedBodylessPostRequest = SignedFetchRequestBase<"POST", undefined>;
export type SignedJsonPutRequest = SignedFetchRequestBase<"PUT", string>;
export type SignedPostRequest = SignedFetchRequestBase<"POST", string>;
export type SignedPatchRequest = SignedFetchRequestBase<"PATCH", string>;

export type SignedFetchRequest =
  | SignedGetRequest
  | SignedDeleteRequest
  | SignedBodylessPutRequest
  | SignedBodylessPostRequest
  | SignedJsonPutRequest
  | SignedPostRequest
  | SignedPatchRequest;

type SignedFetchRequestSnapshot = Readonly<{
  signedRequest: Rfc9421SignedRequest;
  expectedApiOrigin: string;
  signal: AbortSignal;
}>;

export type SignedFetchMethod = NmrSignedRequestMethod;

type SignedFetchFailure =
  | {
      kind: "problem";
      httpStatus: number;
      problem: ApiProblem;
      problemSource: "problem-json" | "informative-problem-json" | "fallback";
      contractIssues?: readonly ProblemResponseContractIssue[];
      retryAfterMs?: number;
    }
  | { kind: "network-error" }
  | { kind: "timeout" };

export type SignedJsonFetchResult =
  | {
      kind: "response";
      httpStatus: number;
      bodyText: string;
      responseHeaders: {
        location: string | null;
      };
    }
  | {
      kind: "malformed-response";
      httpStatus: number;
      reason:
        | "content-type"
        | "invalid-utf8"
        | "cache-control"
        | "nmr-api-topology";
    }
  | { kind: "response-too-large"; httpStatus: number }
  | SignedFetchFailure;

type SignedNoContentSuccess = {
  kind: "no-content";
  httpStatus: 204;
  cacheControl: "no-store";
  maxResponseBytes: number;
};

export type SignedJsonFetchOperation<Method extends SignedFetchMethod> =
  Readonly<{
    method: Method;
    requestBody: "none" | "json";
    maxResponseBytes: number;
    topologyResponse: NmrApiTopologyResponseContract;
    problemResponse: ProblemResponseContract;
  }>;

export type SignedNoContentFetchOperation<Method extends SignedFetchMethod> =
  Readonly<{
    method: Method;
    requestBody: "none" | "json";
    success: SignedNoContentSuccess;
    topologyResponse: NmrApiTopologyResponseContract;
    problemResponse: ProblemResponseContract;
  }>;

export type SignedNoContentFetchResult =
  | { kind: "no-content-response"; httpStatus: 204 }
  | {
      kind: "malformed-response";
      httpStatus: number;
      reason: "status" | "content-type" | "cache-control" | "nmr-api-topology";
    }
  | SignedFetchFailure;

export const SIGNED_FETCH_TIMEOUT_MS = 30_000;

class ResponseTooLargeError extends Error {}
class InvalidUtf8Error extends Error {}
class SignedFetchIoError extends Error {}

/** Execute a signed request whose successful response is bounded JSON. */
export async function executeSignedJsonFetch<Method extends SignedFetchMethod>(
  request: SignedFetchRequestBase<Method, string | undefined>,
  operation: SignedJsonFetchOperation<Method>,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedJsonFetchResult> {
  assertResponseByteLimit(operation.maxResponseBytes);
  return executeSignedFetch(
    request,
    operation.method,
    operation.requestBody,
    { kind: "json", maxResponseBytes: operation.maxResponseBytes },
    operation.topologyResponse,
    operation.problemResponse,
    fetchImpl
  );
}

/** Execute a signed request whose successful response has no content. */
export async function executeSignedNoContentFetch<Method extends SignedFetchMethod>(
  request: SignedFetchRequestBase<Method, string | undefined>,
  operation: SignedNoContentFetchOperation<Method>,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedNoContentFetchResult> {
  assertResponseByteLimit(operation.success.maxResponseBytes);
  return executeSignedFetch(
    request,
    operation.method,
    operation.requestBody,
    operation.success,
    operation.topologyResponse,
    operation.problemResponse,
    fetchImpl
  );
}

function assertResponseByteLimit(maxResponseBytes: number): void {
  if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes <= 0) {
    throw new RangeError(
      "Signed response byte limit must be a positive safe integer."
    );
  }
}

type SignedSuccessExpectation =
  | { kind: "json"; maxResponseBytes: number }
  | SignedNoContentSuccess;

function executeSignedFetch(
  request: SignedFetchRequestBase<SignedFetchMethod, string | undefined>,
  expectedMethod: SignedFetchMethod,
  expectedBody: "none" | "json",
  success: { kind: "json"; maxResponseBytes: number },
  topologyResponse: NmrApiTopologyResponseContract,
  problemResponse: ProblemResponseContract,
  fetchImpl: typeof fetch
): Promise<SignedJsonFetchResult>;
function executeSignedFetch(
  request: SignedFetchRequestBase<SignedFetchMethod, string | undefined>,
  expectedMethod: SignedFetchMethod,
  expectedBody: "none" | "json",
  success: SignedNoContentSuccess,
  topologyResponse: NmrApiTopologyResponseContract,
  problemResponse: ProblemResponseContract,
  fetchImpl: typeof fetch
): Promise<SignedNoContentFetchResult>;
async function executeSignedFetch(
  request: SignedFetchRequestBase<SignedFetchMethod, string | undefined>,
  expectedMethod: SignedFetchMethod,
  expectedBody: "none" | "json",
  success: SignedSuccessExpectation,
  topologyResponse: NmrApiTopologyResponseContract,
  problemResponse: ProblemResponseContract,
  fetchImpl: typeof fetch
): Promise<SignedJsonFetchResult | SignedNoContentFetchResult> {
  const admittedRequest = snapshotSignedFetchRequest(request);
  assertSignedRequestEnvelope(
    admittedRequest.signedRequest,
    expectedMethod,
    expectedBody
  );
  assertSignedRequestApiOrigin(
    admittedRequest.signedRequest.url,
    admittedRequest.expectedApiOrigin
  );
  if (admittedRequest.signal.aborted) {
    throw admittedRequest.signal.reason ??
      new DOMException("The operation was aborted.", "AbortError");
  }
  const transportController = new AbortController();
  let abortCause: "caller" | "timeout" | null = null;
  let rejectCaller!: (reason: unknown) => void;
  const callerCancellation = new Promise<never>((_resolve, reject) => {
    rejectCaller = reject;
  });
  const abortFromCaller = () => {
    if (abortCause !== null) {
      return;
    }
    abortCause = "caller";
    const reason = admittedRequest.signal.reason ??
      new DOMException("The operation was aborted.", "AbortError");
    transportController.abort(reason);
    rejectCaller(reason);
  };
  admittedRequest.signal.addEventListener("abort", abortFromCaller, {
    once: true
  });
  let receivedNonSuccess: {
    httpStatus: number;
    contractIssues: readonly ProblemResponseContractIssue[];
    requestId?: string;
    retryAfterMs?: number;
  } | null = null;
  const timeoutOutcome = (): SignedFetchFailure =>
    receivedNonSuccess === null
      ? { kind: "timeout" }
      : problemFailureFromStatus(
          receivedNonSuccess.httpStatus,
          withContractIssue(receivedNonSuccess.contractIssues, "body"),
          receivedNonSuccess.requestId,
          receivedNonSuccess.retryAfterMs
        );
  let resolveTimeout!: (result: SignedFetchFailure) => void;
  const timeoutResult = new Promise<SignedFetchFailure>((resolve) => {
    resolveTimeout = resolve;
  });
  const timeout = globalThis.setTimeout(() => {
    if (abortCause !== null) {
      return;
    }
    abortCause = "timeout";
    transportController.abort(
      new DOMException("The signed request timed out.", "TimeoutError")
    );
    resolveTimeout(timeoutOutcome());
  }, SIGNED_FETCH_TIMEOUT_MS);

  try {
    const operation = performSignedFetch(
      admittedRequest,
      success,
      topologyResponse,
      problemResponse,
      transportController.signal,
      fetchImpl,
      (httpStatus, contractIssues, requestId, retryAfterMs) => {
        receivedNonSuccess = {
          httpStatus,
          contractIssues: [...contractIssues],
          ...(requestId === undefined ? {} : { requestId }),
          ...(retryAfterMs === undefined ? {} : { retryAfterMs })
        };
      }
    )
      .catch((error: unknown): SignedFetchFailure => {
        if (abortCause === "caller") {
          throw admittedRequest.signal.reason ?? error;
        }
        if (abortCause === "timeout") {
          return timeoutOutcome();
        }
        if (error instanceof SignedFetchIoError) {
          return { kind: "network-error" };
        }
        throw error;
      });
    return freezeSignedFetchResult(
      await Promise.race([operation, timeoutResult, callerCancellation])
    );
  } finally {
    globalThis.clearTimeout(timeout);
    admittedRequest.signal.removeEventListener("abort", abortFromCaller);
  }
}

/** Capture the exact signed envelope and cancellation signal before handoff. */
function snapshotSignedFetchRequest(
  request: SignedFetchRequestBase<SignedFetchMethod, string | undefined>
): SignedFetchRequestSnapshot {
  const snapshot: SignedFetchRequestSnapshot = {
    signedRequest: request.signedRequest,
    expectedApiOrigin: request.expectedApiOrigin,
    signal: request.signal
  };
  return Object.freeze(snapshot);
}

function freezeSignedFetchResult(
  result: SignedJsonFetchResult
): SignedJsonFetchResult;
function freezeSignedFetchResult(
  result: SignedNoContentFetchResult
): SignedNoContentFetchResult;
function freezeSignedFetchResult(
  result: SignedJsonFetchResult | SignedNoContentFetchResult
): SignedJsonFetchResult | SignedNoContentFetchResult;
function freezeSignedFetchResult(
  result: SignedJsonFetchResult | SignedNoContentFetchResult
): SignedJsonFetchResult | SignedNoContentFetchResult {
  if (result.kind === "response") {
    return Object.freeze({
      ...result,
      responseHeaders: Object.freeze({ ...result.responseHeaders })
    });
  }
  if (result.kind === "problem") {
    return Object.freeze({
      ...result,
      problem: Object.freeze({ ...result.problem }),
      ...(result.contractIssues === undefined
        ? {}
        : { contractIssues: Object.freeze([...result.contractIssues]) })
    });
  }
  return Object.freeze({ ...result });
}

function assertSignedRequestEnvelope(
  request: Rfc9421SignedRequest,
  expectedMethod: SignedFetchMethod,
  expectedBody: "none" | "json"
): void {
  requireNmrSignedRequestMethod(expectedMethod);
  requireRfc9421SignedRequest(request);
  if (request.method !== expectedMethod) {
    throw new Error("Signed request method must match its API operation.");
  }
  if (expectedBody === "none" && request.body !== undefined) {
    throw new Error("Signed request must be bodyless for its API operation.");
  }
  if (expectedBody === "json" && typeof request.body !== "string") {
    throw new Error("Signed request must carry a JSON body for its API operation.");
  }
  if (
    request.body !== undefined &&
    request.headers["Content-Type"] !== "application/json"
  ) {
    throw new Error("Signed API request bodies must use application/json.");
  }
}

/** Reject a signed target whose authority differs from its admitted API origin. */
export function assertSignedRequestApiOrigin(
  url: string,
  expectedApiOrigin: string
): void {
  let expected: URL;
  let target: URL;
  try {
    expected = new URL(expectedApiOrigin);
    target = new URL(url);
  } catch {
    throw new Error("Signed request must have a valid expected API origin.");
  }
  if (
    expected.protocol !== "https:" ||
    expected.origin !== expectedApiOrigin ||
    expected.pathname !== "/" ||
    expected.search !== "" ||
    expected.hash !== "" ||
    target.username !== "" ||
    target.password !== "" ||
    target.origin !== expectedApiOrigin
  ) {
    throw new Error("Signed request URL must match its expected API origin.");
  }
}

async function performSignedFetch(
  request: SignedFetchRequestSnapshot,
  success: SignedSuccessExpectation,
  topologyResponse: NmrApiTopologyResponseContract,
  publicProblemContract: ProblemResponseContract,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  observeNonSuccessStatus: (
    httpStatus: number,
    contractIssues: readonly ProblemResponseContractIssue[],
    requestId: string | undefined,
    retryAfterMs: number | undefined
  ) => void
): Promise<SignedJsonFetchResult | SignedNoContentFetchResult> {
    const signedRequest = request.signedRequest;
    const url = signedRequest.url;
    const init: RequestInit = {
      method: signedRequest.method,
      headers: {
        ...signedRequest.headers,
        Accept: `application/json, ${publicProblemContract.contentType}`
      },
      ...(signedRequest.body === undefined ? {} : { body: signedRequest.body }),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal
    };
    let response: Response;
    try {
      response = await fetchImpl(url, init);
    } catch (error) {
      if (error instanceof TypeError) throw new SignedFetchIoError();
      throw error;
    }
    const problemContract = !response.ok ? publicProblemContract : null;
    const problemContractIssues: ProblemResponseContractIssue[] = [];
    const admitsTopology = topologyResponse.admits(
      response.status,
      response.headers.get(NMR_API_TOPOLOGY_HEADER_NAME)
    );
    if (problemContract !== null && !admitsTopology) {
      problemContractIssues.push("nmr-api-topology");
    }
    if (
      problemContract !== null &&
      response.headers.get("cache-control") !== problemContract.cacheControl
    ) {
      problemContractIssues.push("cache-control");
    }
    if (
      problemContract !== null &&
      !isMediaType(
        response.headers.get("content-type"),
        problemContract.contentType
      )
    ) {
      problemContractIssues.push("content-type");
    }
    const retryAfterMs = retryAfterMilliseconds(response.headers.get("retry-after"));
    const responseRequestId = response.headers.get("x-request-id");
    const validResponseRequestId =
      problemContract !== null && problemContract.isRequestId(responseRequestId)
        ? responseRequestId
        : undefined;
    if (
      problemContract !== null &&
      validResponseRequestId === undefined
    ) {
      problemContractIssues.push("request-id");
    }
    if (!response.ok) {
      observeNonSuccessStatus(
        response.status,
        problemContractIssues,
        validResponseRequestId,
        retryAfterMs
      );
    }
    if (response.ok && success.kind === "no-content") {
      await response.body?.cancel().catch(() => undefined);
      if (response.status !== success.httpStatus) {
        return {
          kind: "malformed-response",
          httpStatus: response.status,
          reason: "status"
        };
      }
      if (response.headers.get("content-type") !== null) {
        return {
          kind: "malformed-response",
          httpStatus: response.status,
          reason: "content-type"
        };
      }
      if (response.headers.get("cache-control") !== success.cacheControl) {
        return {
          kind: "malformed-response",
          httpStatus: response.status,
          reason: "cache-control"
        };
      }
      if (!admitsTopology) {
        return {
          kind: "malformed-response",
          httpStatus: response.status,
          reason: "nmr-api-topology"
        };
      }
      return { kind: "no-content-response", httpStatus: success.httpStatus };
    }
    if (response.ok && !isJsonContentType(response.headers.get("content-type"))) {
      await response.body?.cancel().catch(() => undefined);
      return {
        kind: "malformed-response",
        httpStatus: response.status,
        reason: "content-type"
      };
    }
    if (response.ok && response.headers.get("cache-control") !== "no-store") {
      await response.body?.cancel().catch(() => undefined);
      return {
        kind: "malformed-response",
        httpStatus: response.status,
        reason: "cache-control"
      };
    }
    if (response.ok && !admitsTopology) {
      await response.body?.cancel().catch(() => undefined);
      return {
        kind: "malformed-response",
        httpStatus: response.status,
        reason: "nmr-api-topology"
      };
    }
    let bodyText: string;
    try {
      bodyText = await readBoundedBody(
        response,
        success.maxResponseBytes
      );
    } catch (error) {
      if (
        !response.ok &&
        (error instanceof ResponseTooLargeError ||
          error instanceof InvalidUtf8Error ||
          error instanceof SignedFetchIoError)
      ) {
        return problemFailureFromStatus(
          response.status,
          [...problemContractIssues, "body"],
          validResponseRequestId,
          retryAfterMs
        );
      }
      if (error instanceof ResponseTooLargeError) {
        return { kind: "response-too-large", httpStatus: response.status };
      }
      if (error instanceof InvalidUtf8Error) {
        return {
          kind: "malformed-response",
          httpStatus: response.status,
          reason: "invalid-utf8"
        };
      }
      throw error;
    }
    if (response.ok) {
      return {
        kind: "response",
        httpStatus: response.status,
        bodyText,
        responseHeaders: {
          location: response.headers.get("location")
        }
      };
    }
    const decoded = publicProblemContract.decode(
      response.status,
      response.headers.get("content-type"),
      bodyText
    );
    if (
      decoded.source !== "problem-json" &&
      !problemContractIssues.includes("content-type")
    ) {
      problemContractIssues.push("body");
    }
    if (
      decoded.source === "problem-json" &&
      validResponseRequestId !== decoded.problem.requestId &&
      !problemContractIssues.includes("request-id")
    ) {
      problemContractIssues.push("request-id");
    }
    return {
      kind: "problem",
      httpStatus: response.status,
      problemSource: decoded.source,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
      problem:
        decoded.source !== "problem-json" && validResponseRequestId !== undefined
          ? { ...decoded.problem, requestId: validResponseRequestId }
          : decoded.problem,
      ...(problemContractIssues.length === 0
        ? {}
        : { contractIssues: problemContractIssues })
    };
}

function isJsonContentType(contentType: string | null): boolean {
  return isMediaType(contentType, "application/json");
}

function problemFailureFromStatus(
  httpStatus: number,
  contractIssues: readonly ProblemResponseContractIssue[] = [],
  requestId?: string,
  retryAfterMs?: number
): SignedFetchFailure {
  const problem = httpStatusProblem(httpStatus);
  return {
    kind: "problem",
    httpStatus,
    problemSource: "fallback",
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    problem:
      requestId === undefined
        ? problem
        : { ...problem, requestId },
    ...(contractIssues.length === 0 ? {} : { contractIssues })
  };
}

function withContractIssue(
  issues: readonly ProblemResponseContractIssue[],
  issue: ProblemResponseContractIssue
): readonly ProblemResponseContractIssue[] {
  return issues.includes(issue) ? issues : [...issues, issue];
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (
    contentLength !== null &&
    /^\d+$/.test(contentLength) &&
    Number(contentLength) > maxBytes
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new ResponseTooLargeError();
  }
  if (response.body === null) {
    return "";
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let byteLength = 0;
  // Retain decoded chunks until the route-owned byte bound is reached. Joining
  // once avoids repeatedly copying the complete body as the stream arrives.
  const bodyChunks: string[] = [];
  try {
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      const pendingRead = reader.read();
      try {
        chunk = await pendingRead;
      } catch {
        throw new SignedFetchIoError();
      }
      const { done, value } = chunk;
      if (done) {
        try {
          bodyChunks.push(decoder.decode());
          return bodyChunks.join("");
        } catch {
          throw new InvalidUtf8Error();
        }
      }
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ResponseTooLargeError();
      }
      try {
        bodyChunks.push(decoder.decode(value, { stream: true }));
      } catch {
        await reader.cancel().catch(() => undefined);
        throw new InvalidUtf8Error();
      }
    }
  } finally {
    reader.releaseLock();
  }
}
