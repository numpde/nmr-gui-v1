import type { CSSProperties, ReactNode } from "react";

import type { CardReference } from "../../ui/ReferencePopover";
import { DetailSummary } from "../../ui/DetailSummary";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import "./job-details-cards.css";
import { RESOURCE_LABELS } from "../../ui/resource-presentation";

export function JobDetailsCards({
  variant,
  description,
  facts,
  analysisInput,
  reference,
  style
}: Readonly<{
  variant: "draft" | "persisted";
  description: ReactNode;
  facts: ReactNode;
  analysisInput: ReactNode;
  reference: CardReference | null;
  style?: CSSProperties;
}>) {
  return <>
    <DetailSummary
      data-job-details-variant={variant}
      style={style}
      reference={reference}
      description={description}
      facts={facts}
    />
    <DetailCard
      reference={null}
      as="section"
      className="job-details-cards__analysis-input"
      data-job-details-variant={variant}
      style={style}
      aria-label={RESOURCE_LABELS.analysisInput}
    >
      <DetailCardContent>{analysisInput}</DetailCardContent>
    </DetailCard>
  </>;
}
