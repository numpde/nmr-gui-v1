import type { ReactNode } from "react";

type PreviewFact = Readonly<{
  label: string;
  value: ReactNode;
  valueClassName?: string;
}>;

export function PreviewFacts({
  facts,
}: {
  facts: readonly PreviewFact[];
}) {
  return (
    <dl className="preview-facts preview-facts--rows">
      {facts.flatMap((fact, index) => [
        <dt key={`${fact.label}-label-${index}`}>{fact.label}</dt>,
        <dd key={`${fact.label}-value-${index}`} className={fact.valueClassName}>
          {fact.value}
        </dd>
      ])}
    </dl>
  );
}
