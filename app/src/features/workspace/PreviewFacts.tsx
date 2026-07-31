import type { ReactNode } from "react";

type PreviewFact = Readonly<{
  label: string;
  value: ReactNode;
  valueClassName?: string;
}>;

export function PreviewFacts({
  facts,
  layout = "grid",
  className
}: {
  facts: readonly PreviewFact[];
  layout?: "grid" | "rows";
  className?: string;
}) {
  return (
    <dl
      className={`preview-facts preview-facts--${layout}${
        className === undefined ? "" : ` ${className}`
      }`}
    >
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd className={fact.valueClassName}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
