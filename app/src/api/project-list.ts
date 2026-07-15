import { parseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import { isResourceRef, type ResourceRef } from "./resource-ref";
import {
  isProjectListCursorTokenOrNull,
  type ProjectListCursorToken
} from "./list-cursor-token";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import {
  buildProjectListPath,
  getProjectListOperation,
  PROJECT_ITEM_KEYS,
  PROJECT_LIST_MAX_ITEMS,
  PROJECT_LIST_RESPONSE_KEYS,
  PROJECT_LIST_RESPONSE_SCHEMA_ID,
  parseProjectListRequestUrl,
  type ProjectListQuery
} from "./contract";
import { executeSignedJsonFetch } from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  type SignedReadFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type { ProjectListQuery } from "./contract";

export type SignedProjectListRequest = {
  method: "GET";
  url: string;
  expectedApiOrigin: string;
  headers: Record<string, string>;
  signal: AbortSignal;
};

export type ProjectListItem = { projectRef: ResourceRef };

type ProjectListSuccess = {
  schemaId: typeof PROJECT_LIST_RESPONSE_SCHEMA_ID;
  projects: ProjectListItem[];
  nextCursor: ProjectListCursorToken | null;
};

export type ProjectListResult =
  | { status: "success"; httpStatus: number; response: ProjectListSuccess }
  | SignedReadFailure;

const FAILURE_MESSAGES = {
  malformedResponseTitle: "Malformed project-list response",
  timeout: "Project-list request timed out.",
  responseTooLarge: "Project-list response exceeded the client limit.",
  networkError: "Project-list request failed."
} satisfies SignedReadFailureMessages;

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
  const operation = getProjectListOperation();
  const { limit: requestedLimit } = parseProjectListRequestUrl(request.url);
  const result = await executeSignedJsonFetch(
    request,
    operation.method,
    operation.maxResponseBytes,
    fetchImpl
  );
  if (result.kind === "response") {
    return decodeProjectListSuccess(result.httpStatus, result.bodyText, requestedLimit);
  }
  return mapSignedReadFailure(result, FAILURE_MESSAGES);
}

function decodeProjectListSuccess(
  httpStatus: number,
  bodyText: string,
  requestedLimit: number
): ProjectListResult {
  try {
    if (httpStatus !== 200) return malformedSuccess(httpStatus);
    const value = parseJsonWithUniqueObjectNames(bodyText);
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
    if (
      projects.some((project) => project === undefined) ||
      new Set(projects.map((project) => project?.projectRef)).size !==
        projects.length
    ) {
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
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
