import { rootContract } from "../generated/nmr-api/root-contract";

export const NMR_API_TOPOLOGY_HEADER_NAME = rootContract.topology.headerName;

export type GeneratedTopologyContract = Readonly<{
  values: readonly string[];
  requiredStatuses: readonly number[];
}>;

export type NmrApiTopologyResponseContract = Readonly<{
  admits: (httpStatus: number, value: unknown) => boolean;
}>;

/** Apply the generated per-operation response requirement at the transport boundary. */
export function createNmrApiTopologyResponseContract(
  topology: GeneratedTopologyContract
): NmrApiTopologyResponseContract {
  const requiredStatuses = new Set(topology.requiredStatuses);
  const admittedValues = new Set(topology.values);
  return Object.freeze({
    admits: (httpStatus: number, value: unknown) =>
      !requiredStatuses.has(httpStatus) ||
      (typeof value === "string" && admittedValues.has(value))
  });
}
