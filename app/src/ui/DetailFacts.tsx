import type { ReactNode } from "react";

import { METADATA_LABELS } from "./resource-presentation";
import "./detail-facts.css";

export function DetailFacts({
  children
}: Readonly<{ children: ReactNode }>) {
  return <div className="detail-facts-container">
    <DetailFactList>{children}</DetailFactList>
  </div>;
}

export function DetailFactList({
  children,
  className
}: Readonly<{
  children: ReactNode;
  className?: string;
}>) {
  return <dl className={className === undefined
    ? "detail-facts"
    : `detail-facts ${className}`}
  >{children}</dl>;
}

/** A reference occupies the complete metadata row without a visible caption. */
export function ReferenceFact({ children }: Readonly<{ children: ReactNode }>) {
  return <>
    <dt />
    <dd aria-label={METADATA_LABELS.reference}>{children}</dd>
  </>;
}
