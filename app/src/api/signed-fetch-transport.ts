import {
  decodeProblemResponseEnvelope,
  type ApiProblem
} from "../problem/problem-response";

type SignedFetchRequestBase = {
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type SignedFetchRequest = SignedFetchRequestBase & (
  | { method: "GET"; body?: never }
  | { method: "PUT"; body?: never }
  | { method: "POST"; body: string }
);

type SignedFetchFailure =
  | {
      kind: "problem";
      httpStatus: number;
      problem: ApiProblem;
      problemSource: ReturnType<typeof decodeProblemResponseEnvelope>["source"];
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

export type SignedNoContentSuccess = {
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
export const SIGNED_FETCH_MAX_RESPONSE_BYTES = 1024 * 1024;

class ResponseTooLargeError extends Error {}
class InvalidUtf8Error extends Error {}

export async function executeSignedJsonFetch(
  request: SignedFetchRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedJsonFetchResult> {
  return executeSignedFetch(request, { kind: "json" }, fetchImpl);
}

export async function executeSignedNoContentFetch(
  request: SignedFetchRequest,
  success: SignedNoContentSuccess,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedNoContentFetchResult> {
  return executeSignedFetch(request, success, fetchImpl);
}

type SignedSuccessExpectation =
  | { kind: "json" }
  | SignedNoContentSuccess;

function executeSignedFetch(
  request: SignedFetchRequest,
  success: { kind: "json" },
  fetchImpl: typeof fetch
): Promise<SignedJsonFetchResult>;
function executeSignedFetch(
  request: SignedFetchRequest,
  success: SignedNoContentSuccess,
  fetchImpl: typeof fetch
): Promise<SignedNoContentFetchResult>;
async function executeSignedFetch(
  request: SignedFetchRequest,
  success: SignedSuccessExpectation,
  fetchImpl: typeof fetch
): Promise<SignedJsonFetchResult | SignedNoContentFetchResult> {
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
  let receivedNonSuccessStatus: number | null = null;
  const timeoutOutcome = (): SignedFetchFailure =>
    receivedNonSuccessStatus === null
      ? { kind: "timeout" }
      : fallbackProblem(receivedNonSuccessStatus);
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
      (httpStatus) => {
        receivedNonSuccessStatus = httpStatus;
      }
    )
      .catch((error: unknown): SignedFetchFailure => {
        if (abortCause === "caller") {
          throw request.signal.reason ?? error;
        }
        if (abortCause === "timeout") {
          return timeoutOutcome();
        }
        return {
          kind: "network-error",
          message: error instanceof Error ? error.message : "Network request failed."
        };
      });
    return await Promise.race([operation, timeoutResult, callerCancellation]);
  } finally {
    globalThis.clearTimeout(timeout);
    request.signal.removeEventListener("abort", abortFromCaller);
  }
}

async function performSignedFetch(
  request: SignedFetchRequest,
  success: SignedSuccessExpectation,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  observeNonSuccessStatus: (httpStatus: number) => void
): Promise<SignedJsonFetchResult | SignedNoContentFetchResult> {
    const response = await fetchImpl(request.url, {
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
    });
    if (!response.ok) {
      observeNonSuccessStatus(response.status);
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
        SIGNED_FETCH_MAX_RESPONSE_BYTES
      );
    } catch (error) {
      if (!response.ok) {
        return fallbackProblem(response.status);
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
    return {
      kind: "problem",
      httpStatus: response.status,
      problem: decoded.problem,
      problemSource: decoded.source
    };
}

function isJsonContentType(contentType: string | null): boolean {
  return contentType?.split(";", 1)[0]?.trim().toLowerCase() === "application/json";
}

function fallbackProblem(httpStatus: number): SignedFetchFailure {
  const decoded = decodeProblemResponseEnvelope(httpStatus, null, "");
  return {
    kind: "problem",
    httpStatus,
    problem: decoded.problem,
    problemSource: decoded.source
  };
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
      const { done, value } = await reader.read();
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
