import { useEffect, useId, useRef, type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import "./information-tooltip.css";

function placeHelp(trigger: HTMLElement, tooltip: HTMLElement) {
  const { top, bottom } = trigger.getBoundingClientRect();
  const below = document.documentElement.clientHeight - bottom;
  tooltip.dataset.side = top > below ? "above" : "below";
  tooltip.style.setProperty("--information-available-height", `${Math.max(0, top, below)}px`);
}

export function InformationTooltip({
  description,
  href,
  label,
  tooltipId
}: Readonly<{
  description: string;
  href?: string | undefined;
  label: string;
  tooltipId: string;
}>) {
  const trigger = useRef<HTMLElement | null>(null);
  const tooltip = useRef<HTMLSpanElement>(null);
  const anchorName = `--information-${useId().replaceAll(":", "")}`;
  const anchorStyle = { "--information-anchor": anchorName } as CSSProperties;

  useEffect(() => {
    const help = tooltip.current!;
    const reposition = () => { if (trigger.current) placeHelp(trigger.current, help); };
    const stopTracking = () => {
      window.removeEventListener("resize", reposition);
      document.removeEventListener("scroll", reposition, true);
    };
    const trackOpenHelp = () => {
      stopTracking();
      if (help.matches(":popover-open")) {
        window.addEventListener("resize", reposition);
        document.addEventListener("scroll", reposition, true);
      }
    };
    help.addEventListener("toggle", trackOpenHelp);
    return () => {
      stopTracking();
      help.removeEventListener("toggle", trackOpenHelp);
    };
  }, []);

  function show() {
    if (trigger.current && tooltip.current) {
      placeHelp(trigger.current, tooltip.current);
      tooltip.current.showPopover();
    }
  }

  function hide(event: FocusEvent | MouseEvent) {
    const destination = event.relatedTarget;
    if (destination instanceof Node &&
        (trigger.current?.contains(destination) || tooltip.current?.contains(destination))) return;
    if (event.type === "mouseleave" &&
        (trigger.current?.contains(document.activeElement) || tooltip.current?.contains(document.activeElement))) return;
    tooltip.current?.hidePopover();
  }

  function dismiss(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    // Restore focus while still open, so the focus handler cannot reopen it.
    trigger.current?.focus({ preventScroll: true });
    tooltip.current?.hidePopover();
  }

  const interaction = {
    onFocus: show, onMouseEnter: show, onBlur: hide, onMouseLeave: hide,
    onKeyDown: dismiss, style: anchorStyle
  };
  const icon = <svg viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7v4" />
    <circle className="column-information__dot" cx="8" cy="4.75" r="0.75" />
  </svg>;

  return <>
    {href === undefined ? (
      <span
        {...interaction}
        ref={element => { trigger.current = element; }}
        className="column-information__trigger"
        role="img"
        tabIndex={0}
        aria-label={`About ${label}`}
        aria-describedby={tooltipId}
      >{icon}</span>
    ) : (
      <a
        {...interaction}
        ref={element => { trigger.current = element; }}
        className="column-information__trigger"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        aria-label={`Open information about ${label} in a new tab`}
        aria-describedby={tooltipId}
      >{icon}</a>
    )}
    <span
      {...interaction}
      ref={tooltip}
      className="column-information__tooltip"
      id={tooltipId}
      role="tooltip"
      tabIndex={0}
      {...{ popover: "auto" }}
    >{description}</span>
  </>;
}
