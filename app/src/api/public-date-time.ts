import { requirePublicStringSchemaContract } from "./public-contract-source";

const PUBLIC_DATE_TIME_CONTRACT =
  requirePublicStringSchemaContract("PublicDateTime");
if (PUBLIC_DATE_TIME_CONTRACT.format !== "date-time") {
  throw new Error("API contract PublicDateTime must use date-time format.");
}
const PUBLIC_DATE_TIME_RE = new RegExp(PUBLIC_DATE_TIME_CONTRACT.pattern);

export function isPublicDateTimeString(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  if (!PUBLIC_DATE_TIME_RE.test(value)) {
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
