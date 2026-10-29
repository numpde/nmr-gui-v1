import type { ReactNode } from "react";

import "./detail-facts.css";

export function DetailFacts({
  children,
  busy = false
}: Readonly<{ children: ReactNode; busy?: boolean }>) {
  return <div className="detail-facts-container" aria-busy={busy || undefined}>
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
