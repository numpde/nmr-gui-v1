import type { ApiProblem } from "../problem/problem-response";

export function isAuthStatus(status: number): boolean {
  return status === 401 || status === 403;
}

export function isLikelyClockSkew(problem: ApiProblem): boolean {
  const problemText = [problem.title, problem.detail, problem.type]
    .filter((value) => value !== undefined)
    .join(" ");
  return /\b(clock|created|expired|expires|signature expired|timestamp)\b/i.test(
    problemText
  );
}
