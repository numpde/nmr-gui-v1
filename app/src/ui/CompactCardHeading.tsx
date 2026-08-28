import type { ReactElement, ReactNode } from "react";

import "./compact-card-heading.css";

export function CompactCardHeading({
  accessory,
  children,
  title
}: Readonly<{
  accessory?: ReactElement;
  children: ReactNode;
  title: string;
}>) {
  return <div className="compact-card-heading">
    <strong title={title}>{children}</strong>
    {accessory}
  </div>;
}
