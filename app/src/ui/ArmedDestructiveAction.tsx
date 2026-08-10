import { useEffect, useRef, useState } from "react";

const ARMING_DURATION_MS = 2500;

export type ArmedDestructiveActionProps = Readonly<{
  onConfirm: () => void;
  label: string;
  confirmationLabel: string;
}>;

/** Require a second activation of the same focused control for destructive work. */
export function ArmedDestructiveAction({
  onConfirm,
  label,
  confirmationLabel
}: ArmedDestructiveActionProps) {
  const [armed, setArmed] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
  }, []);

  function disarm() {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setArmed(false);
  }

  function handleClick() {
    if (armed) {
      disarm();
      onConfirm();
      return;
    }
    setArmed(true);
    timeoutRef.current = setTimeout(disarm, ARMING_DURATION_MS);
  }

  return (
    <button
      type="button"
      className={armed ? "secondary-button armed-destructive-action" : "secondary-button"}
      aria-label={armed ? confirmationLabel : label}
      aria-pressed={armed}
      onBlur={disarm}
      onClick={handleClick}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          disarm();
        }
      }}
    >
      {armed ? confirmationLabel : label}
    </button>
  );
}
