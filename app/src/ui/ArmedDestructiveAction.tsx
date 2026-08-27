import { type ReactNode, useEffect, useRef, useState } from "react";

import { StableButtonLabel } from "./StableButtonLabel";

const ARMING_DURATION_MS = 2500;

type ArmedDestructiveActionSharedProps = Readonly<{
  onConfirm: () => void;
  label: string;
  confirmationLabel: string;
  children?: ReactNode;
  blocked?: boolean;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
  reserveLabelWidth?: boolean;
  showLabelTooltip?: boolean;
  "aria-describedby"?: string | undefined;
}>;

export type ArmedDestructiveActionProps = ArmedDestructiveActionSharedProps & (
  | Readonly<{
      armed?: undefined;
      onArm?: undefined;
      onDisarm?: undefined;
    }>
  | Readonly<{
      armed: boolean;
      onArm: () => void;
      onDisarm: () => void;
    }>
);

/** Require a second activation of the same focused control for destructive work. */
export function ArmedDestructiveAction({
  onConfirm,
  label,
  confirmationLabel,
  children,
  blocked = false,
  disabled = false,
  busy = false,
  className,
  reserveLabelWidth = false,
  showLabelTooltip = false,
  "aria-describedby": ariaDescribedBy,
  ...control
}: ArmedDestructiveActionProps) {
  const [localArmed, setLocalArmed] = useState(false);
  const controlled = control.armed !== undefined;
  const armed = controlled ? control.armed : localArmed;
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDisarmRef = useRef(control.onDisarm);
  const controlledDisarmRequestedRef = useRef(false);
  onDisarmRef.current = control.onDisarm;

  useEffect(() => () => {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
  }, []);

  function clearDisarmTimer() {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  }

  function disarm() {
    clearDisarmTimer();
    if (controlled) {
      if (!armed) return;
      if (controlledDisarmRequestedRef.current) return;
      controlledDisarmRequestedRef.current = true;
      onDisarmRef.current?.();
    } else {
      setLocalArmed(false);
    }
  }

  useEffect(() => {
    if ((blocked || disabled || busy) && !controlled) disarm();
  }, [blocked, busy, disabled, controlled]);

  useEffect(() => {
    if (!controlled) return;
    clearDisarmTimer();
    controlledDisarmRequestedRef.current = false;
    if (armed) {
      timeoutRef.current = setTimeout(disarm, ARMING_DURATION_MS);
    }
    return clearDisarmTimer;
  }, [armed, controlled]);

  function handleClick() {
    if (blocked) return;
    if (armed) {
      if (!controlled) disarm();
      onConfirm();
      return;
    }
    if (controlled) {
      control.onArm();
    } else {
      setLocalArmed(true);
      timeoutRef.current = setTimeout(disarm, ARMING_DURATION_MS);
    }
  }

  return (
    <button
      type="button"
      className={[
        "secondary-button",
        "destructive-action",
        className,
        armed ? "armed-destructive-action" : undefined
      ].filter((value) => value !== undefined).join(" ")}
      aria-label={armed ? confirmationLabel : label}
      title={showLabelTooltip ? (armed ? confirmationLabel : label) : undefined}
      aria-describedby={ariaDescribedBy}
      aria-disabled={blocked || undefined}
      aria-busy={busy}
      aria-pressed={armed}
      disabled={disabled || busy}
      onBlur={disarm}
      onClick={handleClick}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          disarm();
        }
      }}
    >
      {children ?? (reserveLabelWidth
        ? <StableButtonLabel alternatives={[
            armed ? label : confirmationLabel
          ]}>
            {armed ? confirmationLabel : label}
          </StableButtonLabel>
        : armed ? confirmationLabel : label)}
    </button>
  );
}
