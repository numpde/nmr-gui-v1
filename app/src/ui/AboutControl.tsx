import { useEffect, useId, useRef, useState } from "react";

export function AboutControl({ apiOrigin }: Readonly<{ apiOrigin: string }>) {
  const [open, setOpen] = useState(false);
  const control = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const linksId = useId();

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !control.current?.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function closeAndRestoreFocus() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  return <div ref={control} className="about-control"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (open && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeAndRestoreFocus();
      }
    }}>
    <button ref={button} type="button" className="preference-control"
      title="About" aria-label="About" aria-expanded={open} aria-controls={linksId}
      onClick={() => setOpen(current => !current)}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7v.01" />
      </svg>
    </button>
    <nav id={linksId} className="about-links" aria-label="About links" hidden={!open}>
      <a href="/about.html" target="_blank" rel="noopener noreferrer"
        aria-label="About this app (opens in a new tab)" onClick={closeAndRestoreFocus}>
        About this app
      </a>
      <a href={`${apiOrigin}/api/about/`} target="_blank" rel="noopener noreferrer"
        aria-label="About the NMR API (opens in a new tab)" onClick={closeAndRestoreFocus}>
        About the NMR API
      </a>
    </nav>
  </div>;
}
