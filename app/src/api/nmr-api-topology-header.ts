import { hasExactKeys, isRecord } from "../protocol/object-shape";

import {
  PUBLIC_CONTRACT_SOURCE,
  type PublicContractSource
} from "./public-contract-source";

const HEADER_REF = "#/components/headers/NmrApiTopology";

export type NmrApiTopologyHeaderContract = Readonly<{
  admitsRef: (value: unknown) => boolean;
}>;

/** Admit the shared component target before trusting any operation's `$ref`. */
export function createNmrApiTopologyHeaderContract(
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): NmrApiTopologyHeaderContract {
  const header = source.getHeader("NmrApiTopology");
  const schema = header?.schema;
  if (
    !isRecord(header) ||
    header.required !== true ||
    !isRecord(schema) ||
    !hasExactKeys(schema, ["enum", "type"]) ||
    schema.type !== "string" ||
    !Array.isArray(schema.enum) ||
    schema.enum.length === 0 ||
    !schema.enum.every(
      (value) => typeof value === "string" && value.length > 0
    ) ||
    new Set(schema.enum).size !== schema.enum.length
  ) {
    throw new Error(
      "API contract NmrApiTopology header must publish a required string enum."
    );
  }
  return Object.freeze({
    admitsRef: (value: unknown) =>
      isRecord(value) &&
      hasExactKeys(value, ["$ref"]) &&
      value.$ref === HEADER_REF
  });
}

export const NMR_API_TOPOLOGY_HEADER_CONTRACT =
  createNmrApiTopologyHeaderContract();
