import { useEffect, useRef, useState } from "react";

import { SymbolButton, type ActionSymbolValue } from "./SymbolButton";
import { DeleteIcon } from "./DeleteIcon";

const ARMING_DURATION_MS = 2500;

type ArmedDestructiveActionSharedProps = Readonly<{
  onConfirm: () => void;
  label: string;
  confirmationLabel: string;
  symbol?: ActionSymbolValue;
  blocked?: boolean;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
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
  symbol = <DeleteIcon />,
  blocked = false,
  disabled = false,
  busy = false,
  className,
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
    <SymbolButton
      symbol={symbol}
      className={[
        "secondary-button",
        "destructive-action",
        className,
        armed ? "armed-destructive-action" : undefined
      ].filter((value) => value !== undefined).join(" ")}
      label={armed ? confirmationLabel : label}
      aria-describedby={ariaDescribedBy}
      busy={busy}
      aria-pressed={armed}
      disabled={disabled || busy}
      onBlur={disarm}
      {...(blocked ? { blocked: true } : { onClick: handleClick })}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          disarm();
        }
      }}
    />
  );
}
