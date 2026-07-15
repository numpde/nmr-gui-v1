import {
  decodeProblemResponseEnvelope,
  type ApiProblem,
  type ProblemResponseContractIssue
} from "../problem/problem-response";
import { getProblemResponseContract } from "./contract";

type SignedFetchRequestBase = {
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type SignedFetchRequest = SignedFetchRequestBase & (
  | { method: "GET"; body?: never }
  | { method: "PUT"; body?: never }
  | { method: "POST"; body: string }
);

export type SignedFetchMethod = SignedFetchRequest["method"];

type SignedFetchFailure =
  | {
      kind: "problem";
      httpStatus: number;
      problem: ApiProblem;
      contractIssues?: readonly ProblemResponseContractIssue[];
    }
  | { kind: "network-error"; message: string }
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
export const SIGNED_FETCH_DEFAULT_MAX_RESPONSE_BYTES = 1024 * 1024;

export type SignedJsonFetchOptions = {
  maxResponseBytes?: number;
};

class ResponseTooLargeError extends Error {}
class InvalidUtf8Error extends Error {}
class SignedFetchIoError extends Error {
  constructor(readonly failure: unknown) {
    super("Signed fetch I/O failed.");
  }
}

export async function executeSignedJsonFetch(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod,
  fetchImpl: typeof fetch = globalThis.fetch,
  options: SignedJsonFetchOptions = {}
): Promise<SignedJsonFetchResult> {
  const maxResponseBytes =
    options.maxResponseBytes ?? SIGNED_FETCH_DEFAULT_MAX_RESPONSE_BYTES;
  if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes <= 0) {
    throw new RangeError(
      "Signed response byte limit must be a positive safe integer."
    );
  }
  return executeSignedFetch(
    request,
    expectedMethod,
    { kind: "json", maxResponseBytes },
    fetchImpl
  );
}

export async function executeSignedNoContentFetch(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod,
  success: SignedNoContentSuccess,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedNoContentFetchResult> {
  return executeSignedFetch(request, expectedMethod, success, fetchImpl);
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
  assertSignedRequestEnvelope(request, expectedMethod);
  assertSignedRequestApiOrigin(request.url, request.expectedApiOrigin);
  if (request.signal.aborted) {
    throw request.signal.reason ??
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
    const reason = request.signal.reason ??
      new DOMException("The operation was aborted.", "AbortError");
    transportController.abort(reason);
    rejectCaller(reason);
  };
  request.signal.addEventListener("abort", abortFromCaller, { once: true });
  let receivedNonSuccess: {
    httpStatus: number;
    contractIssues: readonly ProblemResponseContractIssue[];
    requestId?: string;
  } | null = null;
  const timeoutOutcome = (): SignedFetchFailure =>
    receivedNonSuccess === null
      ? { kind: "timeout" }
      : fallbackProblem(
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
      request,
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
          throw request.signal.reason ?? error;
        }
        if (abortCause === "timeout") {
          return timeoutOutcome();
        }
        if (error instanceof SignedFetchIoError) {
          return {
            kind: "network-error",
            message:
              error.failure instanceof Error
                ? error.failure.message
                : "Network request failed."
          };
        }
        throw error;
      });
    return await Promise.race([operation, timeoutResult, callerCancellation]);
  } finally {
    globalThis.clearTimeout(timeout);
    request.signal.removeEventListener("abort", abortFromCaller);
  }
}

function assertSignedRequestEnvelope(
  request: SignedFetchRequest,
  expectedMethod: SignedFetchMethod
): void {
  if (
    expectedMethod !== "GET" &&
    expectedMethod !== "PUT" &&
    expectedMethod !== "POST"
  ) {
    throw new Error("Signed request API operation uses an unsupported method.");
  }
  if (request.method !== expectedMethod) {
    throw new Error("Signed request method must match its API operation.");
  }
  if (expectedMethod === "POST") {
    if (typeof request.body !== "string") {
      throw new Error("Signed POST request must carry its string body.");
    }
    return;
  }
  if (request.body !== undefined) {
    throw new Error("Signed bodyless request must not carry a body.");
  }
}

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
    const url = request.url;
    const init: RequestInit = {
      method: request.method,
      headers: {
        Accept: "application/json, application/problem+json",
        ...request.headers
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
      throw new SignedFetchIoError(error);
    }
    const problemContract = !response.ok
      ? getProblemResponseContract()
      : null;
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
      problemContract !== null &&
      responseRequestId !== null &&
      responseRequestId.length >= problemContract.requestIdMinLength &&
      responseRequestId.length <= problemContract.requestIdMaxLength
        ? responseRequestId
        : undefined;
    if (
      problemContract !== null &&
      (responseRequestId === null ||
        responseRequestId.length < problemContract.requestIdMinLength ||
        responseRequestId.length > problemContract.requestIdMaxLength)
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
        success.kind === "json"
          ? success.maxResponseBytes
          : SIGNED_FETCH_DEFAULT_MAX_RESPONSE_BYTES
      );
    } catch (error) {
      if (
        !response.ok &&
        (error instanceof ResponseTooLargeError ||
          error instanceof InvalidUtf8Error ||
          error instanceof SignedFetchIoError)
      ) {
        return fallbackProblem(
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
    const decoded = decodeProblemResponseEnvelope(
      response.status,
      response.headers.get("content-type"),
      bodyText
    );
    if (
      decoded.source === "fallback" &&
      !problemContractIssues.includes("content-type")
    ) {
      problemContractIssues.push("body");
    }
    if (
      decoded.source === "problem-json" &&
      responseRequestId !== decoded.problem.requestId &&
      !problemContractIssues.includes("request-id")
    ) {
      problemContractIssues.push("request-id");
    }
    return {
      kind: "problem",
      httpStatus: response.status,
      problem:
        decoded.source === "fallback" && validResponseRequestId !== undefined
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

function isMediaType(contentType: string | null, expected: string): boolean {
  return contentType?.split(";", 1)[0]?.trim().toLowerCase() === expected;
}

function fallbackProblem(
  httpStatus: number,
  contractIssues: readonly ProblemResponseContractIssue[] = [],
  requestId?: string
): SignedFetchFailure {
  const decoded = decodeProblemResponseEnvelope(httpStatus, null, "");
  return {
    kind: "problem",
    httpStatus,
    problem:
      requestId === undefined
        ? decoded.problem
        : { ...decoded.problem, requestId },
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
  let bodyText = "";
  try {
    while (true) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      const pendingRead = reader.read();
      try {
        chunk = await pendingRead;
      } catch (error) {
        throw new SignedFetchIoError(error);
      }
      const { done, value } = chunk;
      if (done) {
        try {
          return bodyText + decoder.decode();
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
        bodyText += decoder.decode(value, { stream: true });
      } catch {
        await reader.cancel().catch(() => undefined);
        throw new InvalidUtf8Error();
      }
    }
  } finally {
    reader.releaseLock();
  }
}
