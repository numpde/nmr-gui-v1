import type { ComponentProps, ReactNode } from "react";
import { DetailCard } from "./DetailCard";
import { DetailCardHeader } from "./DetailCardHeader";
import { DetailCardContent } from "./DetailCardContent";
import "./detail-summary.css";

/** Keeps descriptions primary and groups the resource's supporting facts. */
export function DetailSummary({ description, facts, reference, className, ...cardProps }: Readonly<
  Omit<ComponentProps<typeof DetailCard>, "children"> & { description: ReactNode; facts: ReactNode }
>) {
  return <DetailCard {...cardProps} reference={reference} className={className === undefined ? "detail-summary" : `detail-summary ${className}`}>
    <DetailCardContent className="detail-summary__content">
      <DetailCardHeader>{description}</DetailCardHeader>
      <div className="detail-summary__facts">{facts}</div>
    </DetailCardContent>
  </DetailCard>;
}
