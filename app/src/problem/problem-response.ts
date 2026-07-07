export type ApiProblem = {
  status: number;
  title: string;
  detail?: string;
  type?: string;
};

export type DecodedProblemResponse = {
  problem: ApiProblem;
  source: "problem-json" | "fallback";
};

type ProblemJson = {
  status?: unknown;
  title?: unknown;
  detail?: unknown;
  type?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeProblemResponse(
  status: number,
  contentType: string | null,
  bodyText: string
): ApiProblem {
  return decodeProblemResponseEnvelope(status, contentType, bodyText).problem;
}

export function decodeProblemResponseEnvelope(
  status: number,
  contentType: string | null,
  bodyText: string
): DecodedProblemResponse {
  if (isProblemJsonContentType(contentType)) {
    try {
      const parsed: unknown = JSON.parse(bodyText);
      if (isRecord(parsed)) {
        return {
          problem: problemFromJson(status, parsed),
          source: "problem-json"
        };
      }
    } catch {
      return {
        problem: fallbackProblem(status),
        source: "fallback"
      };
    }
  }

  return {
    problem: fallbackProblem(status),
    source: "fallback"
  };
}

function isProblemJsonContentType(contentType: string | null): boolean {
  return (
    contentType
      ?.split(";")[0]
      ?.trim()
      .toLowerCase() === "application/problem+json"
  );
}

function problemFromJson(status: number, problemJson: ProblemJson): ApiProblem {
  const problemStatus =
    typeof problemJson.status === "number" && isHttpStatus(problemJson.status)
      ? problemJson.status
      : status;
  const titleText =
    typeof problemJson.title === "string" ? problemJson.title.trim() : "";
  const title =
    titleText !== ""
      ? titleText
      : `HTTP ${problemStatus}`;
  const detail = optionalProblemText(problemJson.detail);
  const type = optionalProblemText(problemJson.type);

  return {
    status: problemStatus,
    title,
    ...(detail === undefined ? {} : { detail }),
    ...(type === undefined ? {} : { type })
  };
}

function isHttpStatus(value: number): boolean {
  return Number.isInteger(value) && value >= 100 && value <= 599;
}

function optionalProblemText(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function fallbackProblem(status: number): ApiProblem {
  return {
    status,
    title: `HTTP ${status}`
  };
}
