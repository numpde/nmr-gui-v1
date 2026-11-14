export const apiContractFiles: Readonly<Record<"public" | "userSigningV1" | "userSigningV2", string>>;
export function readApiContract(
  name: "public" | "userSigningV1" | "userSigningV2"
): Record<string, unknown>;
