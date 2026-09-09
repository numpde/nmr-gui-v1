import type { ProblemResponseEvidence } from "../../api/problem-response";

type RetryableReadFailure = Readonly<{
  status: "problem";
  httpStatus: number;
}> & ProblemResponseEvidence;

export const READ_RETRY_LIMIT = 2;
export const READ_RETRY_WINDOW_MS = 15_000;

/** Only received temporary HTTP failures qualify; neither thrown ports nor mutation results are replayed. */
export function retryableReadFailure(result: unknown): RetryableReadFailure | undefined {
  if (typeof result !== "object" || result === null ||
    !("status" in result) || result.status !== "problem" ||
    !("httpStatus" in result) ||
    ![429, 502, 503, 504].includes(result.httpStatus as number)) return undefined;
  return result as RetryableReadFailure;
}

export function readRetryDelay(
  failure: RetryableReadFailure,
  retries: number,
  deadline: number
): number | undefined {
  if (retries >= READ_RETRY_LIMIT) return undefined;
  const backoff = 1000 * 2 ** retries + Math.floor(Math.random() * 500);
  const delay = Math.max(backoff, failure.retryAfterMs ?? 0);
  return Date.now() + delay <= deadline ? delay : undefined;
}

export function waitForReadRetry(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener("abort", finish, { once: true });
    if (signal.aborted) finish();
  });
}
