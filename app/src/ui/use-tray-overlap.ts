import { useLayoutEffect, useState, type RefObject } from "react";

const CONTROL_SELECTOR = "main :is(button, a[href], input:not([type=hidden]), textarea, select, summary, [role=button], [role=slider], [tabindex]:not([tabindex='-1']))";
const RETURN_CLEARANCE = 8;
const RETURN_DELAY_MS = 180;

export function useTrayOverlap(tray: RefObject<HTMLDivElement>): boolean {
  const [overlapping, setOverlapping] = useState(false);

  useLayoutEffect(() => {
    const element = tray.current;
    if (element === null) return;
    const dock = element;
    let hidden = false;
    let frame: number | null = null;
    let returnTimer: number | null = null;
    let controls = new Set<HTMLElement>();

    function cancelReturn() {
      if (returnTimer !== null) window.clearTimeout(returnTimer);
      returnTimer = null;
    }

    function measure() {
      frame = null;
      // Opacity leaves this footprint intact while hidden. Clearance keeps a
      // control at the edge from repeatedly hiding and revealing the tray.
      const bounds = dock.getBoundingClientRect();
      const clearance = hidden ? RETURN_CLEARANCE : 0;
      const collision = [...controls].some(control => overlapsVisibleControl(
        control, bounds, clearance
      ));
      if (collision) {
        cancelReturn();
        hidden = true;
        setOverlapping(true);
      } else if (hidden && returnTimer === null) {
        returnTimer = window.setTimeout(() => {
          returnTimer = null;
          hidden = false;
          setOverlapping(false);
        }, RETURN_DELAY_MS);
      }
    }

    function scheduleMeasurement() {
      if (frame === null) frame = requestAnimationFrame(measure);
    }

    const sizes = typeof ResizeObserver === "undefined"
      ? null : new ResizeObserver(scheduleMeasurement);
    sizes?.observe(dock);
    function refreshControls() {
      const next = new Set([...document.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)]
        .filter(control => !dock.contains(control)));
      for (const control of controls) if (!next.has(control)) sizes?.unobserve(control);
      for (const control of next) if (!controls.has(control)) sizes?.observe(control);
      controls = next;
    }

    const content = new MutationObserver(records => {
      if (records.some(record => !dock.contains(record.target))) {
        refreshControls();
        scheduleMeasurement();
      }
    });
    content.observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ["class", "style", "hidden", "open", "tabindex", "role", "href"]
    });
    document.addEventListener("scroll", scheduleMeasurement, true);
    window.addEventListener("resize", scheduleMeasurement);
    refreshControls();
    measure();

    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      cancelReturn();
      sizes?.disconnect();
      content.disconnect();
      document.removeEventListener("scroll", scheduleMeasurement, true);
      window.removeEventListener("resize", scheduleMeasurement);
    };
  }, [tray]);

  return overlapping;
}

function overlapsVisibleControl(control: HTMLElement, tray: DOMRect, clearance: number): boolean {
  const bounds = control.getBoundingClientRect();
  let left = Math.max(bounds.left, tray.left - clearance);
  let right = Math.min(bounds.right, tray.right + clearance);
  let top = Math.max(bounds.top, tray.top - clearance);
  let bottom = Math.min(bounds.bottom, tray.bottom + clearance);
  if (left >= right || top >= bottom) return false;
  if (!control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;

  // A scrolled-out control must not hide the tray through its scrollport's clip.
  for (let parent = control.parentElement; parent !== null; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clip = parent.getBoundingClientRect();
    if (style.overflowX !== "visible") {
      left = Math.max(left, clip.left);
      right = Math.min(right, clip.right);
    }
    if (style.overflowY !== "visible") {
      top = Math.max(top, clip.top);
      bottom = Math.min(bottom, clip.bottom);
    }
    if (left >= right || top >= bottom) return false;
  }
  return true;
}
