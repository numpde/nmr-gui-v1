import {
  decodeProblemResponseEnvelope,
  type ApiProblem
} from "../problem/problem-response";

export type SignedFetchRequest = {
  method: "GET" | "POST";
  url: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
};

export type SignedFetchResult =
  | { kind: "response"; response: Response }
  | {
      kind: "problem";
      httpStatus: number;
      problem: ApiProblem;
      problemSource: ReturnType<typeof decodeProblemResponseEnvelope>["source"];
    }
  | { kind: "network-error"; message: string };

export async function executeSignedFetch(
  request: SignedFetchRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<SignedFetchResult> {
  try {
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
      signal: request.signal
    });
    if (response.ok) {
      return { kind: "response", response };
    }
    const bodyText = await response.text();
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
  } catch (error) {
    if (request.signal.aborted) {
      throw error;
    }
    return {
      kind: "network-error",
      message: error instanceof Error ? error.message : "Network request failed."
    };
  }
}
