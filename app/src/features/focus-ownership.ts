import { useEffect, useRef } from "react";
import type { RefObject } from "react";

export function useFocusOwnership(
  ownerRef: RefObject<HTMLElement | null>,
  initiallyOwned = true
) {
  const owned = useRef(initiallyOwned);

  useEffect(() => {
    const activeElement = document.activeElement;
    if (activeElement !== document.body) {
      owned.current =
        activeElement !== null &&
        ownerRef.current?.contains(activeElement) === true;
    }

    const trackOwnership = (event: FocusEvent) => {
      owned.current =
        event.target instanceof Node &&
        ownerRef.current?.contains(event.target) === true;
    };
    document.addEventListener("focusin", trackOwnership);
    return () => document.removeEventListener("focusin", trackOwnership);
  }, [ownerRef]);

  return owned;
}
