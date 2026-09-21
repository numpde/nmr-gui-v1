import { useState, type ReactNode } from "react";
import { DisclosureRegion } from "./DisclosureRegion";

export function InlineDisclosure({
  label,
  children,
  initiallyExpanded = false
}: Readonly<{
  label: string;
  children: ReactNode;
  initiallyExpanded?: boolean;
}>) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  return <DisclosureRegion
    label={label}
    expanded={expanded}
    action={expanded ? "collapse" : "expand"}
    onToggle={() => setExpanded((current) => !current)}
  >
    {children}
  </DisclosureRegion>;
}
