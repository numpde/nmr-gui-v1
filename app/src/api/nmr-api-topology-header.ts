import { hasExactKeys, isRecord } from "../protocol/object-shape";

import {
  PUBLIC_CONTRACT_SOURCE,
  type PublicApiOperation,
  type PublicContractSource
} from "./public-contract-source";

const HEADER_REF = "#/components/headers/NmrApiTopology";
export const NMR_API_TOPOLOGY_HEADER_NAME = "Nmr-Api-Topology";

export type NmrApiTopologyHeaderContract = Readonly<{
  admitsRef: (value: unknown) => boolean;
  admitsValue: (value: unknown) => value is string;
}>;

export type NmrApiTopologyResponseContract = Readonly<{
  admits: (httpStatus: number, value: unknown) => boolean;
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
  const admittedValues = new Set(schema.enum);
  return Object.freeze({
    admitsRef: (value: unknown) =>
      isRecord(value) &&
      hasExactKeys(value, ["$ref"]) &&
      value.$ref === HEADER_REF,
    admitsValue: (value: unknown): value is string =>
      typeof value === "string" && admittedValues.has(value)
  });
}

/** Require the shared topology header on every response declared by an operation. */
export function createNmrApiTopologyResponseContract(
  operation: PublicApiOperation,
  source: PublicContractSource = PUBLIC_CONTRACT_SOURCE
): NmrApiTopologyResponseContract {
  const header = createNmrApiTopologyHeaderContract(source);
  const responses = operation.responses;
  if (!isRecord(responses)) {
    throw incompatibleOperationResponses();
  }
  const statuses = Object.entries(responses);
  if (statuses.some(([status]) => !/^[1-5][0-9]{2}$/.test(status))) {
    throw new Error(
      "API contract topology responses must use concrete HTTP status codes."
    );
  }
  if (
    statuses.length === 0 ||
    statuses.some(([, response]) => {
      if (!isRecord(response) || !isRecord(response.headers)) return true;
      return !header.admitsRef(response.headers[NMR_API_TOPOLOGY_HEADER_NAME]);
    })
  ) {
    throw incompatibleOperationResponses();
  }
  const requiredStatuses = new Set(statuses.map(([status]) => Number(status)));
  return Object.freeze({
    admits: (httpStatus: number, value: unknown) =>
      !requiredStatuses.has(httpStatus) || header.admitsValue(value)
  });
}

function incompatibleOperationResponses(): Error {
  return new Error(
    "API contract operations must publish NmrApiTopology on every declared response."
  );
}
