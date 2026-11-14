import { useMemo } from "react";
import { formattedJsonChunks } from "../../ui/formatted-json-chunks";
import "./read-only-job-input.css";

export function ReadOnlyJobInput({
  specification
}: Readonly<{ specification: string }>) {
  const formattedJson = useMemo(() => {
    try {
      JSON.parse(specification);
    } catch (error) {
      if (error instanceof SyntaxError) return undefined;
      throw error;
    }
    return Array.from(formattedJsonChunks(specification)).join("");
  }, [specification]);
  return <pre className={`read-only-job-input${formattedJson === undefined ? "" : " read-only-job-input--json"}`}
    tabIndex={formattedJson === undefined ? undefined : 0}>
    {formattedJson ?? specification}
  </pre>;
}
