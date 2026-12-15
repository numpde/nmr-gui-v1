import { useEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import "./information-tooltip.css";

function triggerIntersectsScrollports(trigger: HTMLElement) {
  const bounds = trigger.getBoundingClientRect();
  let left = Math.max(0, bounds.left);
  let right = Math.min(document.documentElement.clientWidth, bounds.right);
  let top = Math.max(0, bounds.top);
  let bottom = Math.min(document.documentElement.clientHeight, bounds.bottom);
  for (let parent = trigger.parentElement; parent !== null; parent = parent.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const clip = parent.getBoundingClientRect();
    if (overflowX !== "visible") {
      left = Math.max(left, clip.left + parent.clientLeft);
      right = Math.min(right, clip.left + parent.clientLeft + parent.clientWidth);
    }
    if (overflowY !== "visible") {
      top = Math.max(top, clip.top + parent.clientTop);
      bottom = Math.min(bottom, clip.top + parent.clientTop + parent.clientHeight);
    }
  }
  return left < right && top < bottom;
}

function placeHelp(trigger: HTMLElement, tooltip: HTMLElement) {
  const { left, right, top, bottom } = trigger.getBoundingClientRect();
  const height = document.documentElement.clientHeight;
  const below = height - bottom;
  const above = top > below;
  const inlineStart = getComputedStyle(trigger).direction === "rtl"
    ? document.documentElement.clientWidth - right : left;
  tooltip.style.top = above ? "auto" : `${bottom}px`;
  tooltip.style.bottom = above ? `${height - top}px` : "auto";
  tooltip.style.setProperty("--information-inline-start", `${inlineStart}px`);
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

  useEffect(() => {
    const help = tooltip.current!;
    let layoutObserver: ResizeObserver | undefined;
    const reposition = () => {
      const control = trigger.current;
      if (control === null) return;
      if (triggerIntersectsScrollports(control)) placeHelp(control, help);
      else help.hidePopover();
    };
    const stopTracking = () => {
      window.removeEventListener("resize", reposition);
      document.removeEventListener("scroll", reposition, true);
      layoutObserver?.disconnect();
      layoutObserver = undefined;
    };
    const trackOpenHelp = (event: Event) => {
      stopTracking();
      if ((event as ToggleEvent).newState === "open") {
        const control = trigger.current;
        if (control !== null) placeHelp(control, help);
        window.addEventListener("resize", reposition);
        document.addEventListener("scroll", reposition, true);
        layoutObserver = new ResizeObserver(reposition);
        for (let ancestor = trigger.current; ancestor !== null; ancestor = ancestor.parentElement) {
          layoutObserver.observe(ancestor);
        }
      }
    };
    help.addEventListener("beforetoggle", trackOpenHelp);
    return () => {
      stopTracking();
      help.removeEventListener("beforetoggle", trackOpenHelp);
    };
  }, []);

  function show() {
    tooltip.current?.showPopover();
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
    onKeyDown: dismiss
  };
  const icon = <svg viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7v4" />
    <circle className="column-information__dot" cx="8" cy="4.75" r="0.75" />
  </svg>;

  // Activation must show help: hover or focus may already have opened it.
  return <>
    {href === undefined ? (
      <button
        {...interaction}
        ref={element => { trigger.current = element; }}
        className="column-information__trigger"
        type="button"
        {...{ popovertarget: tooltipId, popovertargetaction: "show" }}
        aria-label={`About ${label}`}
        aria-describedby={tooltipId}
      >{icon}</button>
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
