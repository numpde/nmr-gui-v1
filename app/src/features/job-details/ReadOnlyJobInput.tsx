import "./read-only-job-input.css";

export function ReadOnlyJobInput({
  specification
}: Readonly<{ specification: string }>) {
  return <pre className="read-only-job-input">{specification}</pre>;
}
