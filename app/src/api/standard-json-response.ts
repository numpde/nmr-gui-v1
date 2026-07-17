import { hasExactKeys, isRecord } from "../protocol/object-shape";

export function isStandardJsonSuccessResponse(
  response: unknown,
  schemaName: string
): boolean {
  if (!isRecord(response)) return false;
  const headers = response.headers;
  const cacheControl = isRecord(headers) ? headers["Cache-Control"] : undefined;
  const cacheControlSchema = isRecord(cacheControl)
    ? cacheControl.schema
    : undefined;
  const content = response.content;
  const jsonContent = isRecord(content) ? content["application/json"] : undefined;
  const schema = isRecord(jsonContent) ? jsonContent.schema : undefined;
  return (
    isRecord(headers) &&
    hasExactKeys(headers, ["Cache-Control"]) &&
    isRecord(cacheControl) &&
    hasExactKeys(cacheControl, ["schema"]) &&
    isRecord(cacheControlSchema) &&
    hasExactKeys(cacheControlSchema, ["const", "type"]) &&
    cacheControlSchema.type === "string" &&
    cacheControlSchema.const === "no-store" &&
    isRecord(content) &&
    hasExactKeys(content, ["application/json"]) &&
    isRecord(jsonContent) &&
    hasExactKeys(jsonContent, ["schema"]) &&
    isRecord(schema) &&
    hasExactKeys(schema, ["$ref"]) &&
    schema.$ref === `#/components/schemas/${schemaName}`
  );
}
