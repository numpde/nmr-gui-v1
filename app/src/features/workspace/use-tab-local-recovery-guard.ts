import { useCallback, useLayoutEffect, useRef } from "react";

export function useTabLocalRecoveryGuard(
  required: boolean
): () => void {
  const attached = useRef(false);
  const preventRecoveryLoss = useCallback((event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = "";
  }, []);
  const reconcile = useCallback((next: boolean) => {
    if (attached.current === next) return;
    if (next) {
      window.addEventListener("beforeunload", preventRecoveryLoss);
    } else {
      window.removeEventListener("beforeunload", preventRecoveryLoss);
    }
    attached.current = next;
  }, [preventRecoveryLoss]);
  const arm = useCallback(() => {
    reconcile(true);
  }, [reconcile]);

  useLayoutEffect(() => {
    reconcile(required);
  });
  useLayoutEffect(() => () => {
    reconcile(false);
  }, [reconcile]);

  return arm;
}
