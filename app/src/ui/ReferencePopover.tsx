import { useRef } from "react";
import { Popover } from "@base-ui/react/popover";
import { OpaqueIdentifier } from "./OpaqueIdentifier";
import "./icon-button.css";
import "./reference-popover.css";

export type CardReference = Readonly<{ value: string; label: string }>;

/** Owns technical identity inspection independently of card selection. */
export function ReferencePopover({ value, label }: CardReference) {
  const actions = useRef<Popover.Root.Actions>(null);
  return <Popover.Root key={value} actionsRef={actions}>
    <Popover.Trigger
      className="icon-button reference-popover__trigger"
      aria-label={`Show ${label}`}
      title={`Show ${label}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 3 6 21M18 3l-3 18M4 9h17M3 15h17" />
      </svg>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner className="reference-popover__positioner" side="bottom" align="end" sideOffset={6}>
        <Popover.Popup className="reference-popover__popup" data-card-actions>
          <Popover.Title className="reference-popover__title">{label}</Popover.Title>
          <div className="reference-popover__value">
            <OpaqueIdentifier value={value} label={label} abbreviate={false} onCopied={() => actions.current?.close()} />
          </div>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>;
}
