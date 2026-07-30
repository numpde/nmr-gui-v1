// Owns the public ExecutionAttemptRef scalar shared by attempt and result
// transports.
import { requirePublicStringSchemaContract } from "./public-contract-source";

const EXECUTION_ATTEMPT_REF_CONTRACT =
  requirePublicStringSchemaContract("ExecutionAttemptRef");

declare const EXECUTION_ATTEMPT_REF_TYPE: unique symbol;

export type ExecutionAttemptRef = string & {
  readonly [EXECUTION_ATTEMPT_REF_TYPE]: true;
};

export function isExecutionAttemptRef(
  value: unknown
): value is ExecutionAttemptRef {
  return EXECUTION_ATTEMPT_REF_CONTRACT.matches(value);
}
