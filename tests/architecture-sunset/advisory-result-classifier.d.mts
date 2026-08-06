export const ADVISORY_EXIT_CODE: 10;

export function classifyArchitectureReport(report: unknown): {
  kind: "green" | "yellow" | "blocking";
  exitCode?: 10;
  reason?: string;
  failures?: readonly unknown[];
  violations?: readonly string[];
};
