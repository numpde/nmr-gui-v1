import type { ReactNode } from "react";

import "./compact-card-heading.css";

export function CompactCardHeading({
  children,
  title
}: Readonly<{
  children: ReactNode;
  title: string;
}>) {
  return <strong className="compact-card-heading" title={title}>
    {children}
  </strong>;
}
