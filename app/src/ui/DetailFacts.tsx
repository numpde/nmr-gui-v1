import type { ReactNode } from "react";

import "./detail-facts.css";

export function DetailFacts({
  children
}: Readonly<{ children: ReactNode }>) {
  return <div className="detail-facts-container">
    <dl className="detail-facts">{children}</dl>
  </div>;
}
