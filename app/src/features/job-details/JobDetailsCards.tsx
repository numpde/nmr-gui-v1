import type { CSSProperties, ReactNode } from "react";

import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import "./job-details-cards.css";

export function JobDetailsCards({
  variant,
  description,
  facts,
  analysisInput,
  style
}: Readonly<{
  variant: "draft" | "persisted";
  description: ReactNode;
  facts: ReactNode;
  analysisInput: ReactNode;
  style?: CSSProperties;
}>) {
  return <>
    <DetailCard
      className="job-details-cards__summary"
      data-job-details-variant={variant}
      style={style}
    >
      <DetailCardContent className="job-details-cards__summary-content">
        {description}
        <div className="job-details-cards__fact-group">{facts}</div>
      </DetailCardContent>
    </DetailCard>
    <DetailCard
      as="section"
      className="job-details-cards__analysis-input"
      data-job-details-variant={variant}
      style={style}
      aria-label="Analysis input"
    >
      <DetailCardContent>{analysisInput}</DetailCardContent>
    </DetailCard>
  </>;
}
