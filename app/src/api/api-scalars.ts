import { isWellFormedUnicode } from "../protocol/unicode";
import {
  getPublicComponentSchema,
  requirePublicStringExclusionContract
} from "./public-contract-source";

const PUBLIC_NON_EMPTY_TEXT_CONTRACT =
  requirePublicStringExclusionContract("NonEmptyText");
if (
  PUBLIC_NON_EMPTY_TEXT_CONTRACT.minLength !== 1 ||
  getPublicComponentSchema("NonEmptyText")?.["x-nmr-runtime-validator"] !==
    "require_non_empty_text"
) {
  throw new Error(
    "API contract NonEmptyText must remain nonempty and identify its reviewed runtime validator."
  );
}

export function isPublicNonEmptyText(value: unknown): value is string {
  return (
    PUBLIC_NON_EMPTY_TEXT_CONTRACT.matches(value) &&
    isWellFormedUnicode(value)
  );
}

export function isSafeIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}
