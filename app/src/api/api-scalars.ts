import { isWellFormedUnicode } from "../protocol/unicode";
import {
  requirePublicStringExclusionContract
} from "./public-contract-source";

const PUBLIC_NON_EMPTY_TEXT_CONTRACT =
  requirePublicStringExclusionContract("NonEmptyText");
if (
  PUBLIC_NON_EMPTY_TEXT_CONTRACT.minLength !== 1
) {
  throw new Error(
    "API contract NonEmptyText must remain nonempty."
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
