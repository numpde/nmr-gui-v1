import type { ApiMethod, ApiOperation } from "../../../src/api/public-operation-contract";
import { publicApiResponse } from "./public-api-response";
import { publicContractOperation } from "./public-contract-fixture";

type ProblemSchema = {
  properties: {
    type: { const: string }; title: { const: string }; code: { enum: string[] };
  };
  oneOf?: { properties: { code: { const?: string; enum?: string[] }; detail?: { const: string } } }[];
};
type Options = { type?: string; code?: string; detail?: string; requestId?: string; instance?: string; uploadRef?: string };

/** Build valid evidence from the supplied operation; malformed tests mutate it afterwards. */
type ProblemOperation = Pick<
  ApiOperation<ApiMethod>,
  "method" | "pathTemplate" | "problemResponse"
>;

export function publicProblemBody(operation: ProblemOperation, status: number, options: Options = {}) {
  const source = publicContractOperation(operation);
  const responses = source.responses as Record<string, { content: {
    "application/problem+json": { schema: ProblemSchema | { oneOf: ProblemSchema[] } }
  } }>;
  const outer = responses[String(status)]!.content["application/problem+json"].schema;
  const alternatives = "properties" in outer ? [outer] : outer.oneOf;
  if (alternatives.length > 1 && options.type === undefined) throw new Error("Select a Problem type for this status.");
  const selected = alternatives.filter(schema => options.type === undefined || schema.properties.type.const === options.type);
  if (selected.length !== 1) throw new Error("Select exactly one declared Problem type.");
  const schema = selected[0]!;
  const code = options.code ?? schema.properties.code.enum[0]!;
  const branch = schema.oneOf?.find(({ properties }) => properties.code.const === code || properties.code.enum?.includes(code));
  const body = {
    status, type: schema.properties.type.const, title: schema.properties.title.const,
    code, detail: options.detail ?? branch?.properties.detail?.const ?? "The request could not be completed.",
    request_id: options.requestId ?? "fixture-request",
    instance: options.instance ?? "urn:nmr-api:request:fixture-request",
    ...(options.uploadRef === undefined ? {} : { upload_ref: options.uploadRef })
  };
  // Guards fixture callers; decoder tests also keep independent literal and schema-mutation cases.
  if (operation.problemResponse.decode(status, "application/problem+json", JSON.stringify(body)).source !== "problem-json") {
    throw new Error("Problem fixture does not satisfy the supplied operation.");
  }
  return body;
}

export function publicProblemResponse(operation: ProblemOperation, status: number, options: Options = {}): Response {
  const body = publicProblemBody(operation, status, options);
  return publicApiResponse(JSON.stringify(body), { status, headers: {
    "content-type": "application/problem+json", "cache-control": "no-store", "x-request-id": body.request_id
  } });
}
