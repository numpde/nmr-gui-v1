import { hasExactKeys, isRecord } from "../protocol/object-shape";

import {
  NMR_API_TOPOLOGY_HEADER_CONTRACT,
  type NmrApiTopologyHeaderContract
} from "./nmr-api-topology-header";

export function isStandardJsonSuccessResponse(
  response: unknown,
  schemaName: string
): boolean {
  if (!isRecord(response)) return false;
  const headers = response.headers;
  const content = response.content;
  const jsonContent = isRecord(content) ? content["application/json"] : undefined;
  const schema = isRecord(jsonContent) ? jsonContent.schema : undefined;
  return (
    hasStandardNoStoreHeaders(headers) &&
    isRecord(content) &&
    hasExactKeys(content, ["application/json"]) &&
    isRecord(jsonContent) &&
    hasExactKeys(jsonContent, ["schema"]) &&
    isRecord(schema) &&
    hasExactKeys(schema, ["$ref"]) &&
    schema.$ref === `#/components/schemas/${schemaName}`
  );
}

export function hasStandardNoStoreHeaders(
  value: unknown,
  additionalNames: readonly string[] = [],
  topologyHeader: NmrApiTopologyHeaderContract =
    NMR_API_TOPOLOGY_HEADER_CONTRACT
): value is Record<string, unknown> {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "Cache-Control",
      "Nmr-Api-Topology",
      ...additionalNames
    ])
  ) return false;
  const cacheControl = value["Cache-Control"];
  return isRecord(cacheControl) &&
    hasExactKeys(cacheControl, ["schema"]) &&
    isRecord(cacheControl.schema) &&
    hasExactKeys(cacheControl.schema, ["const", "type"]) &&
    cacheControl.schema.type === "string" &&
    cacheControl.schema.const === "no-store" &&
    topologyHeader.admitsRef(value["Nmr-Api-Topology"]);
}
