import type { ReactNode } from "react";

type PreviewFact = Readonly<{
  label: string;
  value: ReactNode;
  valueClassName?: string;
}>;

export function PreviewFacts({
  facts,
  layout = "grid"
}: {
  facts: readonly PreviewFact[];
  layout?: "grid" | "rows";
}) {
  return (
    <dl className={`preview-facts preview-facts--${layout}`}>
      {layout === "rows"
        ? facts.flatMap((fact, index) => [
            <dt key={`${fact.label}-label-${index}`}>{fact.label}</dt>,
            <dd
              key={`${fact.label}-value-${index}`}
              className={fact.valueClassName}
            >
              {fact.value}
            </dd>
          ])
        : facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd className={fact.valueClassName}>{fact.value}</dd>
          </div>
        ))}
    </dl>
  );
}
