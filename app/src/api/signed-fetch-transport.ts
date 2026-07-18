/** Executes signed requests while owning response limits, policy, and cancellation. */
import { isMediaType } from "../protocol/media-type";
import {
  requireNmrSignedRequestMethod,
  type NmrSignedRequestMethod
} from "../protocol/nmr-signed-request-method";

import {
  getProblemResponseContract,
  httpStatusProblem,
  type ApiProblem,
  type ProblemResponseContractIssue
} from "./problem-response";

type SignedFetchRequestBase = Readonly<{
  url: string;
  expectedApiOrigin: string;
  headers: Readonly<Record<string, string>>;
  signal: AbortSignal;
}>;

export type SignedGetRequest = SignedFetchRequestBase & {
  method: "GET";
  body?: never;
};

export type SignedPutRequest = SignedFetchRequestBase & {
  method: "PUT";
  body?: never;
};

export type SignedPostRequest = SignedFetchRequestBase & {
  method: "POST";
  body: string;
};

export type SignedPatchRequest = SignedFetchRequestBase & {
  method: "PATCH";
  body: string;
};

export type SignedFetchRequest =
  | SignedGetRequest
  | SignedPutRequest
  | SignedPostRequest
  | SignedPatchRequest;

export type SignedFetchMethod = NmrSignedRequestMethod;

type SignedFetchFailure =
  | {
      kind: "problem";
      httpStatus: number;
      problem: ApiProblem;
      problemSource: "problem-json" | "informative-problem-json" | "fallback";
      contractIssues?: readonly ProblemResponseContractIssue[];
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
      reason: "content-type" | "invalid-utf8" | "cache-control";
    }
  | { kind: "response-too-large"; httpStatus: number }
  | SignedFetchFailure;

type SignedNoContentSuccess = {
  kind: "no-content";
  httpStatus: 204;
  cacheControl: "no-store";
  maxResponseBytes: number;
};

export type SignedNoContentFetchResult =
  | { kind: "no-content-response"; httpStatus: 204 }
  | {
      kind: "malformed-response";
      httpStatus: number;
      reason: "status" | "content-type" | "cache-control";
    }
  | SignedFetchFailure;

export const SIGNED_FETCH_TIMEOUT_MS = 30_000;

class ResponseTooLargeError extends Error {}
class InvalidUtf8Error extends Error {}
class SignedFetchIoError extends Error {}

/** Execute a signed request whose successful response is bounded JSON. */
export async function executeSignedJsonFetch(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod,
  maxResponseBytes: number,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedJsonFetchResult> {
  assertResponseByteLimit(maxResponseBytes);
  return executeSignedFetch(
    request,
    expectedMethod,
    { kind: "json", maxResponseBytes },
    fetchImpl
  );
}

/** Execute a signed request whose successful response has no content. */
export async function executeSignedNoContentFetch(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod,
  success: SignedNoContentSuccess,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedNoContentFetchResult> {
  assertResponseByteLimit(success.maxResponseBytes);
  return executeSignedFetch(request, expectedMethod, success, fetchImpl);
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
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod,
  success: { kind: "json"; maxResponseBytes: number },
  fetchImpl: typeof fetch
): Promise<SignedJsonFetchResult>;
function executeSignedFetch(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod,
  success: SignedNoContentSuccess,
  fetchImpl: typeof fetch
): Promise<SignedNoContentFetchResult>;
async function executeSignedFetch(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod,
  success: SignedSuccessExpectation,
  fetchImpl: typeof fetch
): Promise<SignedJsonFetchResult | SignedNoContentFetchResult> {
  const admittedRequest = snapshotSignedFetchRequest(request);
  assertSignedRequestEnvelope(admittedRequest, expectedMethod);
  assertSignedRequestApiOrigin(
    admittedRequest.url,
    admittedRequest.expectedApiOrigin
  );
  assertSignedContentProfile(admittedRequest, expectedMethod);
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
  } | null = null;
  const timeoutOutcome = (): SignedFetchFailure =>
    receivedNonSuccess === null
      ? { kind: "timeout" }
      : problemFailureFromStatus(
          receivedNonSuccess.httpStatus,
          withContractIssue(receivedNonSuccess.contractIssues, "body"),
          receivedNonSuccess.requestId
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
      transportController.signal,
      fetchImpl,
      (httpStatus, contractIssues, requestId) => {
        receivedNonSuccess = {
          httpStatus,
          contractIssues: [...contractIssues],
          ...(requestId === undefined ? {} : { requestId })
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
  request: SignedFetchRequest
): SignedFetchRequest {
  return Object.freeze({
    method: request.method,
    url: request.url,
    expectedApiOrigin: request.expectedApiOrigin,
    headers: Object.freeze({ ...request.headers }),
    signal: request.signal,
    ...(request.body === undefined ? {} : { body: request.body })
  }) as SignedFetchRequest;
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
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod
): void {
  requireNmrSignedRequestMethod(expectedMethod);
  if (request.method !== expectedMethod) {
    throw new Error("Signed request method must match its API operation.");
  }
  if (expectedMethod === "POST" || expectedMethod === "PATCH") {
    if (typeof request.body !== "string") {
      throw new Error("Signed content-bearing request must carry its string body.");
    }
  } else if (request.body !== undefined) {
    throw new Error("Signed bodyless request must not carry a body.");
  }
  if (Object.keys(request.headers).some((name) => name.toLowerCase() === "accept")) {
    throw new Error("Signed request must not override transport-owned Accept.");
  }
  const expectedHeaders = expectedMethod === "POST" || expectedMethod === "PATCH"
    ? ["Content-Digest", "Content-Type", "Signature", "Signature-Input"]
    : ["Signature", "Signature-Input"];
  const actualHeaders = Object.keys(request.headers).sort();
  if (
    actualHeaders.length !== expectedHeaders.length ||
    actualHeaders.some((name, index) => name !== expectedHeaders[index]) ||
    actualHeaders.some((name) => request.headers[name]?.length === 0)
  ) {
    throw new Error(
      "Signed request headers must be the exact signer-owned profile."
    );
  }
  // Constructing Headers here keeps malformed local values outside the
  // network-failure boundary owned by fetch.
  new Headers(request.headers);
}

function assertSignedContentProfile(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod
): void {
  if (expectedMethod !== "POST" && expectedMethod !== "PATCH") return;
  if (typeof request.body !== "string") {
    throw new Error("Signed content-bearing request must carry its string body.");
  }
  if (
    request.headers["Content-Type"] !== "application/json"
  ) {
    throw new Error(
      "Signed Content-Type must match the canonical JSON body profile."
    );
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
  request: SignedFetchRequest,
  success: SignedSuccessExpectation,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  observeNonSuccessStatus: (
    httpStatus: number,
    contractIssues: readonly ProblemResponseContractIssue[],
    requestId: string | undefined
  ) => void
): Promise<SignedJsonFetchResult | SignedNoContentFetchResult> {
    const publicProblemContract = getProblemResponseContract();
    const url = request.url;
  const init: RequestInit = {
      method: request.method,
      headers: {
        ...request.headers,
        Accept: `application/json, ${publicProblemContract.contentType}`
      },
      ...(request.body === undefined ? {} : { body: request.body }),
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
        validResponseRequestId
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
          validResponseRequestId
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
  requestId?: string
): SignedFetchFailure {
  const problem = httpStatusProblem(httpStatus);
  return {
    kind: "problem",
    httpStatus,
    problemSource: "fallback",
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
