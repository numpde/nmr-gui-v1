import { tryParseJsonWithUniqueObjectNames } from "../protocol/strict-json";

import type { ApiClient } from "./client";
import type { ProjectRef } from "./project-ref";
import {
  isProjectListCursorToken,
  type ProjectListCursorToken
} from "./list-cursor-token";
import { operation as generatedOperation } from "../generated/nmr-api/operation-projectList";
import { apiOperation, singleJsonSuccess } from "./public-operation-contract";
import { buildListRequestPath, parseListRequestUrl } from "./public-list-query";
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

export type ProjectListQuery = {
  limit?: number;
  cursor?: ProjectListCursorToken;
};

export const PROJECT_LIST_RESPONSE_SCHEMA_ID = generatedOperation.responseSchemaId;
export const PROJECT_LIST_DEFAULT_LIMIT = generatedOperation.pagination.defaultLimit;
export const PROJECT_LIST_MAX_ITEMS = generatedOperation.pagination.maximumLimit;
export const PROJECT_LIST_OPERATION = apiOperation(generatedOperation);
const operation = PROJECT_LIST_OPERATION;
const generatedSuccess = singleJsonSuccess(generatedOperation);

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

export function buildProjectListPath(query: ProjectListQuery = {}): `/${string}` {
  return buildListRequestPath({
    path: generatedOperation.pathTemplate,
    limit: query.limit,
    cursor: query.cursor,
    maximumLimit: PROJECT_LIST_MAX_ITEMS,
    maxQueryBytes: generatedOperation.maxQueryBytes,
    isCursor: isProjectListCursorToken,
    label: "Project-list"
  });
}

export function parseProjectListRequestUrl(url: string): {
  limit: number;
  cursor?: ProjectListCursorToken;
} {
  return parseListRequestUrl(url, {
    expectedPath: generatedOperation.pathTemplate,
    operation: generatedOperation,
    allowedNames: ["limit", "cursor"],
    defaultLimit: PROJECT_LIST_DEFAULT_LIMIT,
    maxItems: PROJECT_LIST_MAX_ITEMS,
    isCursor: isProjectListCursorToken,
    label: "Project-list"
  }).pagination;
}

export async function runProjectList(
  request: SignedProjectListRequest,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<ProjectListResult> {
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
  if (httpStatus !== generatedSuccess.status) return malformedSuccess(httpStatus);
  const parsed = tryParseJsonWithUniqueObjectNames(bodyText);
  if (!parsed.ok) return malformedSuccess(httpStatus);
  const value = parsed.value;
  if (
    !generatedSuccess.validate(value) ||
    value.projects.length > requestedLimit
  ) {
    return malformedSuccess(httpStatus);
  }
  const projects = value.projects.map((project) => Object.freeze({
    projectRef: project.project_ref as ProjectRef,
    description: project.description
  }));
  if (new Set(projects.map((project) => project.projectRef)).size !== projects.length) {
    return malformedSuccess(httpStatus);
  }
  return Object.freeze({
    status: "success",
    httpStatus,
    response: Object.freeze({
      schemaId: PROJECT_LIST_RESPONSE_SCHEMA_ID,
      projects: Object.freeze(projects),
      nextCursor: value.next_cursor as ProjectListCursorToken | null
    })
  });
}

function malformedSuccess(httpStatus: number): ProjectListResult {
  return malformedSignedReadFailure(httpStatus, FAILURE_MESSAGES.malformedResponseTitle);
}
