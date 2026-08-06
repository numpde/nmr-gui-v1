import { RequestInputError } from "../../api/request-input-error";

export function safeSignedActionError(
  error: unknown,
  fallback: string
): string {
  return error instanceof RequestInputError ? error.message : fallback;
}
