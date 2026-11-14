import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const apiContractFiles = {
  public: "public/openapi/openapi.v1.json",
  userSigningV1: "security/user_private_signing_schema/user_private_signing.v1.schema.json",
  userSigningV2: "security/user_private_signing_schema/user_private_signing.v2.schema.json"
};

// The caller supplies a filesystem root; contract loading has no Git dependency.
export function readApiContract(name) {
  const root = process.env.API_CONTRACT_ROOT;
  if (!root) {
    throw new Error("API_CONTRACT_ROOT is required; set it to the directory containing public/openapi and security/user_private_signing_schema.");
  }
  if (!Object.hasOwn(apiContractFiles, name)) throw new Error(`Unknown API contract: ${name}`);
  return JSON.parse(readFileSync(resolve(root, apiContractFiles[name]), "utf8"));
}
