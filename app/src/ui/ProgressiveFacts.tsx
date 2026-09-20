import { Fragment, useId, useState, type ReactNode } from "react";
import { DetailFacts } from "./DetailFacts";
import { DisclosureButton } from "./DisclosureButton";
import "./inline-disclosure.css";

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
  const contentId = useId();
  const hasMore = visibleCount < facts.length;
  const expanded = visibleCount > 0;
  if (facts.length === 0) return null;
  return <div className="inline-disclosure">
    <section id={contentId} aria-label={label} hidden={!expanded} className="inline-disclosure__content">
      <DetailFacts>
        {facts.slice(0, visibleCount).map(fact => <Fragment key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </Fragment>)}
      </DetailFacts>
    </section>
    <DisclosureButton
      label={`${hasMore ? "Show more" : "Show less"} of ${label}`}
      action={hasMore ? "expand" : "collapse"}
      contentId={contentId}
      expanded={expanded}
      onClick={() => setVisibleCount(count => hasMore
        ? Math.min(count + FACTS_PER_REVEAL, facts.length)
        : 0)}
    />
  </div>;
}
