import { Fragment, useState, type ReactNode } from "react";
import { DetailFacts } from "./DetailFacts";
import { DisclosureRegion } from "./DisclosureRegion";
import { progressiveDisclosureLabel } from "./disclosure-presentation";

const FACTS_PER_REVEAL = 3;

/**
 * Reveals whole rows so hidden facts cannot leave focusable controls behind.
 * Key by resource identity to reset the reveal when switching records.
 */
export function ProgressiveFacts({ label, facts }: Readonly<{
  label: string;
  facts: readonly Readonly<{ label: string; value: ReactNode }>[];
}>) {
  const [visibleCount, setVisibleCount] = useState(0);
  const hasMore = visibleCount < facts.length;
  const expanded = visibleCount > 0;
  if (facts.length === 0) return null;
  return <DisclosureRegion
    label={label}
    buttonLabel={progressiveDisclosureLabel(hasMore, label)}
    action={hasMore ? "expand" : "collapse"}
    expanded={expanded}
    onToggle={() => setVisibleCount(count => hasMore
      ? Math.min(count + FACTS_PER_REVEAL, facts.length)
      : 0)}
  >
    <DetailFacts>
      {facts.slice(0, visibleCount).map(fact => <Fragment key={fact.label}>
        <dt>{fact.label}</dt>
        <dd>{fact.value}</dd>
      </Fragment>)}
    </DetailFacts>
  </DisclosureRegion>;
}
