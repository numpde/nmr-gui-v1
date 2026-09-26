// Owns the public ExecutionAttemptRef scalar shared by attempt and result
// transports.
import { validateExecutionAttemptRef } from "../generated/nmr-api/validator-validateExecutionAttemptRef.js";

declare const EXECUTION_ATTEMPT_REF_TYPE: unique symbol;

export type ExecutionAttemptRef = string & {
  readonly [EXECUTION_ATTEMPT_REF_TYPE]: true;
};

export function isExecutionAttemptRef(
  value: unknown
): value is ExecutionAttemptRef {
  return validateExecutionAttemptRef(value);
}
