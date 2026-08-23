import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import { isProjectRef, type ProjectRef } from "./project-ref";
import { isProjectDescription } from "./project-description";
import {
  isProjectListCursorTokenOrNull,
  type ProjectListCursorToken
} from "./list-cursor-token";
import {
  hasExactKeys,
  isRecord,
  parseUniqueArrayItems
} from "../protocol/object-shape";
import {
  buildProjectListPath,
  getProjectListOperation,
  PROJECT_ITEM_KEYS,
  PROJECT_LIST_RESPONSE_KEYS,
  PROJECT_LIST_RESPONSE_SCHEMA_ID,
  parseProjectListRequestUrl,
  type ProjectListQuery
} from "./contract";
import {
  executeSignedJsonFetch,
  type SignedGetRequest
} from "./signed-fetch-transport";
import {
  malformedSignedReadFailure,
  mapSignedReadFailure,
  type SignedReadFailure,
  type SignedReadFailureMessages
} from "./signed-read-failure";

export type { ProjectListQuery } from "./contract";

export type SignedProjectListRequest = SignedGetRequest;

export type ProjectListItem = Readonly<{
  projectRef: ProjectRef;
  description: string;
}>;

type ProjectListSuccess = {
  schemaId: typeof PROJECT_LIST_RESPONSE_SCHEMA_ID;
  projects: readonly ProjectListItem[];
  nextCursor: ProjectListCursorToken | null;
};

export type ProjectListResult =
  | { status: "success"; httpStatus: 200; response: ProjectListSuccess }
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
  const { limit: requestedLimit } = parseProjectListRequestUrl(request.signedRequest.url);
  const result = await executeSignedJsonFetch(
    request,
    operation,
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
  if (httpStatus !== 200) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !isRecord(value) ||
    !hasExactKeys(value, PROJECT_LIST_RESPONSE_KEYS) ||
    value.schema_id !== PROJECT_LIST_RESPONSE_SCHEMA_ID ||
    !Array.isArray(value.projects) ||
    value.projects.length > requestedLimit ||
    !isProjectListCursorTokenOrNull(value.next_cursor)
  ) {
    return malformedSuccess(httpStatus);
  }
  const projects = parseUniqueArrayItems(
    value.projects,
    parseProjectListItem,
    (project) => project.projectRef
  );
  if (projects === undefined) return malformedSuccess(httpStatus);
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
      projects: Object.freeze(projects),
      nextCursor: value.next_cursor
    })
  });
}

function parseProjectListItem(value: unknown): ProjectListItem | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, PROJECT_ITEM_KEYS) ||
    !isProjectRef(value.project_ref) ||
    !isProjectDescription(value.description)
  ) {
    return undefined;
  }
  return Object.freeze({
    projectRef: value.project_ref,
    description: value.description
  });
}

function malformedSuccess(httpStatus: number): ProjectListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
