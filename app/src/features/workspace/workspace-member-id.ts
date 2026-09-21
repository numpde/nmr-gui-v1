/** Identifies a directory card independently of its description or loaded metadata. */
export function workspaceMemberId(noun: "upload" | "provider", reference: string): string {
  return `workspace-${noun}-${reference}`;
}
