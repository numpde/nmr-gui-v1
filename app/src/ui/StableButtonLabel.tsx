import type { ReactNode } from "react";

import "./stable-button-label.css";

export function StableButtonLabel({
  alternatives,
  children
}: Readonly<{
  alternatives: readonly ReactNode[];
  children: ReactNode;
}>) {
  return <span className="stable-button-label">
    {[children, ...alternatives].map((label, index) => (
      <span
        key={index}
        data-visible={index === 0}
        aria-hidden={index === 0 ? undefined : true}
      >
        {label}
      </span>
    ))}
  </span>;
}
