import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

export function usePreferenceWheel(
  control: RefObject<HTMLElement | null>,
  onStep: (direction: -1 | 1) => void
): void {
  const latestStep = useRef(onStep);
  useLayoutEffect(() => {
    latestStep.current = onStep;
  }, [onStep]);

  useEffect(() => {
    const element = control.current;
    if (element === null) return;
    function changeWithWheel(event: WheelEvent): void {
      if (
        event.ctrlKey || event.metaKey || event.deltaY === 0 ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
      ) return;
      // Keep vertical scrolling on the control, including at preference bounds.
      event.preventDefault();
      latestStep.current(event.deltaY > 0 ? 1 : -1);
    }
    element.addEventListener("wheel", changeWithWheel, { passive: false });
    return () => element.removeEventListener("wheel", changeWithWheel);
  }, [control]);
}
