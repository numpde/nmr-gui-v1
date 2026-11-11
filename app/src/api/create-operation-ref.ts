import { secureRandomBytes } from "../browser/secure-random";
import { requireOperationRef, type OperationRef } from "./operation-ref";

const OPERATION_RANDOM_BYTES = 16;

export function createOperationRef(operation: "job-create" | "upload-create"): OperationRef {
  const randomBytes = secureRandomBytes(OPERATION_RANDOM_BYTES);
  const randomId = Array.from(randomBytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return requireOperationRef(
    "generated operation reference",
    `operation:${operation}:${randomId}`
  );
}
