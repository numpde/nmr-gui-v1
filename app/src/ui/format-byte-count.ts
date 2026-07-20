export function formatByteCount(value: number): string {
  return `${value.toLocaleString("en-US")} byte${value === 1 ? "" : "s"}`;
}
