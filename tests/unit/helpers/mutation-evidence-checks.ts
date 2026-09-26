import { expect, it, vi } from "vitest";
import type { ApiOperation } from "../../../src/api/public-operation-contract";
import { publicProblemResponse } from "./public-problem-response";
import { publicContractOperation } from "./public-contract-fixture";

/** Exercise each runner using its own declared outcomes and Problem alternatives. */
export function mutationEvidenceChecks<Request>(
  operation: Pick<
    ApiOperation<"DELETE" | "PATCH" | "POST" | "PUT">,
    "method" | "pathTemplate" | "problemResponse"
  >,
  prepare: () => Promise<Request>,
  run: (request: Request, fetch: typeof globalThis.fetch) => Promise<{ status: string }>,
  isDefinitiveRejectionStatus: (status: number) => boolean
) {
  const source = publicContractOperation(operation);
  const responses = source.responses as Record<string, { content?: {
    "application/problem+json"?: { schema: { properties?: { type: { const: string } }; oneOf?: { properties: { type: { const: string } } }[] } }
  } }>;
  const cases = Object.entries(responses).flatMap(([status, response]) => {
    const schema = response.content?.["application/problem+json"]?.schema;
    if (!schema) return [];
    const types = schema.properties ? [schema.properties.type.const] : schema.oneOf!.map(branch => branch.properties.type.const);
    return types.flatMap(type => ["verified", "cache-drift", "correlation-drift", "informative", "proxy"].map(evidence => ({ status: Number(status), type, evidence })));
  });
  it.each(cases)("requires operation evidence for refusal: $status $type $evidence", async ({ status, type, evidence }) => {
    let response = publicProblemResponse(operation, status, { type });
    if (evidence === "cache-drift") response.headers.delete("cache-control");
    if (evidence === "correlation-drift") response.headers.set("x-request-id", "different-request");
    if (evidence === "informative") {
      const body = await response.json() as Record<string, unknown>;
      response = new Response(JSON.stringify({ ...body, type: "urn:intermediary:problem" }), { status, headers: response.headers });
    }
    if (evidence === "proxy") response = new Response("<h1>Proxy refusal</h1>", { status });
    const fetch = vi.fn<typeof globalThis.fetch>(async () => response);
    expect(await run(await prepare(), fetch)).toMatchObject({
      status: evidence === "verified" && isDefinitiveRejectionStatus(status) ? "rejected" : "unconfirmed"
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
}
