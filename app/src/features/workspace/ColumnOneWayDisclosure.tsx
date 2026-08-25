import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { ColumnSymbolButton } from "./ColumnSymbolButton";

export function ColumnOneWayDisclosure({
  label,
  className,
  children
}: Readonly<{
  label: string;
  className?: string;
  children: ReactNode;
}>) {
  const [revealed, setRevealed] = useState(false);
  const revealedRegion = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (revealed) revealedRegion.current?.focus();
  }, [revealed]);

  if (!revealed) {
    return <ColumnSymbolButton
      className="column-one-way-disclosure__reveal"
      label={label}
      symbol="…"
      busy={false}
      disabled={false}
      onClick={() => setRevealed(true)}
    />;
  }

  return (
    <section
      ref={revealedRegion}
      className={`column-one-way-disclosure__content${
        className === undefined ? "" : ` ${className}`
      }`}
      aria-label={label}
      tabIndex={-1}
    >{children}</section>
  );
}
