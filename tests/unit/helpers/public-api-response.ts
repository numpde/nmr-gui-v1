import {
  NMR_API_TOPOLOGY_HEADER_NAME
} from "../../../src/api/nmr-api-topology-header";
import { rootContract } from "../../../src/generated/nmr-api/root-contract";

const TEST_API_TOPOLOGY = "web";
if (!(rootContract.topology.values as readonly string[]).includes(TEST_API_TOPOLOGY)) {
  throw new Error("The test API topology must be admitted by the public contract.");
}

/** Build a response with the shared public-route topology fact unless overridden. */
export function publicApiResponse(
  body?: BodyInit | null,
  init: ResponseInit = {}
): Response {
  const headers = new Headers(init.headers);
  if (!headers.has(NMR_API_TOPOLOGY_HEADER_NAME)) {
    headers.set(NMR_API_TOPOLOGY_HEADER_NAME, TEST_API_TOPOLOGY);
  }
  return new Response(body, { ...init, headers });
}
