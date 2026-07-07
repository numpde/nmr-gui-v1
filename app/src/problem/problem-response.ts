export type ApiProblem = {
  status: number;
  title: string;
  detail?: string;
  type?: string;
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
  if (contentType?.includes("application/problem+json") === true) {
    try {
      const parsed: unknown = JSON.parse(bodyText);
      if (isRecord(parsed)) {
        return problemFromJson(status, parsed);
      }
    } catch {
      return fallbackProblem(status);
    }
  }

  return fallbackProblem(status);
}

function problemFromJson(status: number, problemJson: ProblemJson): ApiProblem {
  const problemStatus =
    typeof problemJson.status === "number" ? problemJson.status : status;
  const title =
    typeof problemJson.title === "string" && problemJson.title.trim() !== ""
      ? problemJson.title
      : `HTTP ${problemStatus}`;

  return {
    status: problemStatus,
    title,
    ...(typeof problemJson.detail === "string"
      ? { detail: problemJson.detail }
      : {}),
    ...(typeof problemJson.type === "string" ? { type: problemJson.type } : {})
  };
}

function fallbackProblem(status: number): ApiProblem {
  return {
    status,
    title: `HTTP ${status}`
  };
}
