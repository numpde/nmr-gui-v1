import type { ComponentProps, ReactNode } from "react";
import { DetailCard } from "./DetailCard";
import { DetailCardContent } from "./DetailCardContent";
import "./detail-summary.css";

/** Keeps descriptions primary and groups the resource's supporting facts. */
export function DetailSummary({ description, facts, className, ...cardProps }: Readonly<
  Omit<ComponentProps<typeof DetailCard>, "children"> & { description: ReactNode; facts: ReactNode }
>) {
  return <DetailCard {...cardProps} className={className === undefined ? "detail-summary" : `detail-summary ${className}`}>
    <DetailCardContent className="detail-summary__content">
      {description}
      <div className="detail-summary__facts">{facts}</div>
    </DetailCardContent>
  </DetailCard>;
}
