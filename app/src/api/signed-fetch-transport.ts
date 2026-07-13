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
  | { method: "POST"; body: string }
);

export type SignedFetchResult =
  | { kind: "response"; httpStatus: number; bodyText: string }
  | {
      kind: "malformed-response";
      httpStatus: number;
      reason: "content-type" | "invalid-utf8";
    }
  | {
      kind: "problem";
      httpStatus: number;
      problem: ApiProblem;
      problemSource: ReturnType<typeof decodeProblemResponseEnvelope>["source"];
    }
  | { kind: "network-error"; message: string }
  | { kind: "timeout" }
  | { kind: "response-too-large"; httpStatus: number };

export const SIGNED_FETCH_TIMEOUT_MS = 30_000;
export const SIGNED_FETCH_MAX_RESPONSE_BYTES = 1024 * 1024;

class ResponseTooLargeError extends Error {}
class InvalidUtf8Error extends Error {}

export async function executeSignedFetch(
  request: SignedFetchRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedFetchResult> {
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
  const timeoutOutcome = (): SignedFetchResult =>
    receivedNonSuccessStatus === null
      ? { kind: "timeout" }
      : fallbackProblem(receivedNonSuccessStatus);
  let resolveTimeout!: (result: SignedFetchResult) => void;
  const timeoutResult = new Promise<SignedFetchResult>((resolve) => {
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
      transportController.signal,
      fetchImpl,
      (httpStatus) => {
        receivedNonSuccessStatus = httpStatus;
      }
    )
      .catch((error: unknown): SignedFetchResult => {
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
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  observeNonSuccessStatus: (httpStatus: number) => void
): Promise<SignedFetchResult> {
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
    if (response.ok && !isJsonContentType(response.headers.get("content-type"))) {
      await response.body?.cancel().catch(() => undefined);
      return {
        kind: "malformed-response",
        httpStatus: response.status,
        reason: "content-type"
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
      return { kind: "response", httpStatus: response.status, bodyText };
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

function fallbackProblem(httpStatus: number): SignedFetchResult {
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
