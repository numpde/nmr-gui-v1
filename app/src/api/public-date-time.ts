import { schema as publicDateTimeSchema } from "../generated/nmr-api/schema-PublicDateTime";
import { validatePublicDateTime } from "../generated/nmr-api/validator-validatePublicDateTime.js";

if (publicDateTimeSchema.format !== "date-time") {
  throw new Error("API contract PublicDateTime must use date-time format.");
}

export function isPublicDateTimeString(value: unknown): value is string {
  if (!validatePublicDateTime(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  return day <= daysInMonth(year, month);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}
