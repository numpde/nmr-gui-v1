import type { ApiProblem } from "../problem/problem-response";

import type { ApiClient } from "./client";
import { isAuthStatus, isLikelyClockSkew } from "./api-problem-classification";
import {
  isProjectListCursorToken,
  isProjectListCursorTokenOrNull,
  isResourceRef
} from "./api-scalars";
import { hasExactKeys, isRecord } from "./api-response-shape";
import {
  buildProjectListPath,
  getProjectListOperation,
  PROJECT_ITEM_KEYS,
  PROJECT_LIST_DEFAULT_LIMIT,
  PROJECT_LIST_MAX_ITEMS,
  PROJECT_LIST_RESPONSE_KEYS,
  PROJECT_LIST_RESPONSE_SCHEMA_ID,
  type ProjectListQuery
} from "./contract";
import { executeSignedFetch } from "./signed-fetch-transport";

export type { ProjectListQuery } from "./contract";

export type SignedProjectListRequest = {
  method: "GET";
  url: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type ProjectListItem = { projectRef: string };

export type ProjectListSuccess = {
  schemaId: typeof PROJECT_LIST_RESPONSE_SCHEMA_ID;
  projects: ProjectListItem[];
  nextCursor: string | null;
};

export type ProjectListResult =
  | { status: "success"; httpStatus: number; response: ProjectListSuccess }
  | { status: "auth-failure"; httpStatus: number; problem: ApiProblem }
  | { status: "clock-skew"; httpStatus: number; problem: ApiProblem }
  | { status: "problem"; httpStatus: number; problem: ApiProblem }
  | { status: "malformed-success"; httpStatus: number; problem: ApiProblem }
  | { status: "timeout"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
  | { status: "network-error"; message: string };

export function buildProjectListUrl(
  apiClient: ApiClient,
  query: ProjectListQuery = {}
): string {
  return apiClient.url(buildProjectListPath(query));
}

export async function runProjectList(
  request: SignedProjectListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<ProjectListResult> {
  const requestedLimit = listLimitFromSignedRequest(request.url);
  const result = await executeSignedFetch(request, fetchImpl);
  if (result.kind === "response") {
    return decodeProjectListSuccess(result.httpStatus, result.bodyText, requestedLimit);
  }
  if (result.kind === "malformed-response") {
    return malformedSuccess(result.httpStatus);
  }
  if (result.kind === "timeout") {
    return { status: "timeout", message: "Project-list request timed out." };
  }
  if (result.kind === "response-too-large") {
    return {
      status: "response-too-large",
      httpStatus: result.httpStatus,
      message: "Project-list response exceeded the client limit."
    };
  }
  if (result.kind === "problem") {
    const { httpStatus, problem } = result;
    if (isAuthStatus(httpStatus) && isLikelyClockSkew(problem)) {
      return { status: "clock-skew", httpStatus, problem };
    }
    if (isAuthStatus(httpStatus)) {
      return { status: "auth-failure", httpStatus, problem };
    }
    return { status: "problem", httpStatus, problem };
  }
  return { status: "network-error", message: "Project-list request failed." };
}

function listLimitFromSignedRequest(url: string): number {
  const parsed = new URL(url);
  if (
    parsed.pathname !== getProjectListOperation().pathTemplate ||
    parsed.hash !== ""
  ) {
    throw new Error("Signed Project-list request must target the Project-list route.");
  }
  for (const name of parsed.searchParams.keys()) {
    if (name !== "limit" && name !== "cursor") {
      throw new Error("Signed Project-list request contains an unsupported query field.");
    }
  }
  const limits = parsed.searchParams.getAll("limit");
  const cursors = parsed.searchParams.getAll("cursor");
  if (limits.length > 1 || cursors.length > 1) {
    throw new Error("Signed Project-list request must not duplicate query fields.");
  }
  if (cursors.length === 1 && !isProjectListCursorToken(cursors[0])) {
    throw new Error("Signed Project-list request has an invalid cursor.");
  }
  return limits.length === 0
    ? PROJECT_LIST_DEFAULT_LIMIT
    : parseSignedLimit(limits[0]!);
}

function parseSignedLimit(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new Error("Signed Project-list request has an invalid limit.");
  }
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit > PROJECT_LIST_MAX_ITEMS) {
    throw new Error("Signed Project-list request has an invalid limit.");
  }
  return limit;
}

function decodeProjectListSuccess(
  httpStatus: number,
  bodyText: string,
  requestedLimit: number
): ProjectListResult {
  try {
    if (httpStatus !== 200) return malformedSuccess(httpStatus);
    const value: unknown = JSON.parse(bodyText);
    if (
      !isRecord(value) ||
      !hasExactKeys(value, PROJECT_LIST_RESPONSE_KEYS) ||
      value.schema_id !== PROJECT_LIST_RESPONSE_SCHEMA_ID ||
      !Array.isArray(value.projects) ||
      value.projects.length > PROJECT_LIST_MAX_ITEMS ||
      value.projects.length > requestedLimit ||
      !isProjectListCursorTokenOrNull(value.next_cursor)
    ) {
      return malformedSuccess(httpStatus);
    }
    const projects = value.projects.map(parseProjectListItem);
    if (projects.some((project) => project === undefined)) {
      return malformedSuccess(httpStatus);
    }
    return {
      status: "success",
      httpStatus,
      response: {
        schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
        projects: projects as ProjectListItem[],
        nextCursor: value.next_cursor
      }
    };
  } catch {
    return malformedSuccess(httpStatus);
  }
}

function parseProjectListItem(value: unknown): ProjectListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, PROJECT_ITEM_KEYS) ||
    !isResourceRef(value.project_ref)
  ) {
    return undefined;
  }
  return { projectRef: value.project_ref };
}

function malformedSuccess(httpStatus: number): ProjectListResult {
  return {
    status: "malformed-success",
    httpStatus,
    problem: { status: httpStatus, title: "Malformed project-list response" }
  };
}
