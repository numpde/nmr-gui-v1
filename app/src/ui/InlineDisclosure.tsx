import { SymbolButton } from "./SymbolButton";
import { useId, useState, type ReactNode } from "react";
import "./inline-disclosure.css";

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
  const contentId = useId();
  return <div className="inline-disclosure">
    <SymbolButton
      label={`${expanded ? "Show less" : "Show more"} ${label}`}
      symbol={!expanded ? "↓" : "↑"}
      className="inline-disclosure__toggle"
      aria-controls={contentId}
      aria-expanded={expanded}
      disabled={false}
      busy={false}
      onClick={() => setExpanded((current) => !current)}
    />
    <section
      id={contentId}
      className="inline-disclosure__content"
      aria-label={label}
      hidden={!expanded}
    >{children}</section>
  </div>;
}
