/** Names the received HTTP status without interpreting its API meaning. */
export function httpStatusLabel(status: number): string {
  return `HTTP ${status}`;
}
