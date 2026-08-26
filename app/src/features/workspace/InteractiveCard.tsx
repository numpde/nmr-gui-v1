import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState
} from "react";

import type { IdentityColorStyle } from "../../ui/identity-color";

type PointerGesture = {
  clientX: number;
  clientY: number;
  dragged: boolean;
  pointerId: number;
};

const ACTIVATION_FEEDBACK_DURATION_MS = 100;
const TAP_MOVEMENT_TOLERANCE_PX = 4;

export type InteractiveCardActivation =
  Readonly<{
    label: string;
    disabled: boolean;
    selected: boolean;
    onActivate: () => void;
  }>;

export function InteractiveCard({
  actions,
  activation,
  className,
  children,
  identityColor
}: Readonly<{
  actions?: ReactNode;
  activation: InteractiveCardActivation;
  className?: string;
  children: ReactNode;
  identityColor?: IdentityColorStyle;
}>) {
  const activationButton = useRef<HTMLButtonElement>(null);
  const activationFeedbackFrame = useRef<number | undefined>(undefined);
  const activationFeedbackTimeout = useRef<number | undefined>(undefined);
  const pointerGesture = useRef<PointerGesture | null>(null);
  const [pressFeedbackVisible, setPressFeedbackVisible] = useState(false);
  const disabled = activation.disabled;

  useEffect(() => {
    return cancelScheduledActivationFeedback;
  }, []);

  function cancelScheduledActivationFeedback(): void {
    if (activationFeedbackFrame.current !== undefined) {
      window.cancelAnimationFrame(activationFeedbackFrame.current);
      activationFeedbackFrame.current = undefined;
    }
    window.clearTimeout(activationFeedbackTimeout.current);
    activationFeedbackTimeout.current = undefined;
  }

  function showActivationFeedback(): void {
    cancelScheduledActivationFeedback();
    setPressFeedbackVisible(true);
    activationFeedbackFrame.current = window.requestAnimationFrame(() => {
      activationFeedbackFrame.current = undefined;
      activationFeedbackTimeout.current = window.setTimeout(() => {
        activationFeedbackTimeout.current = undefined;
        setPressFeedbackVisible(false);
      }, ACTIVATION_FEEDBACK_DURATION_MS);
    });
  }

  function beginPointerGesture(event: PointerEvent<HTMLElement>): void {
    if (
      event.button !== 0 ||
      event.isPrimary === false
    ) return;
    cancelScheduledActivationFeedback();
    pointerGesture.current = null;
    if (disabled || targetIsInteractive(event.target)) {
      setPressFeedbackVisible(false);
      return;
    }
    pointerGesture.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      dragged: false,
      pointerId: event.pointerId
    };
    setPressFeedbackVisible(true);
  }

  function trackPointerGesture(event: PointerEvent<HTMLElement>): void {
    const gesture = pointerGesture.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) return;
    if (movedBeyondTapTolerance(gesture, event.clientX, event.clientY)) {
      gesture.dragged = true;
      setPressFeedbackVisible(false);
    }
  }

  function hidePressFeedbackOnPointerLeave(
    event: PointerEvent<HTMLElement>
  ): void {
    if (pointerGesture.current?.pointerId !== event.pointerId) return;
    setPressFeedbackVisible(false);
  }

  function cancelPointerGesture(event: PointerEvent<HTMLElement>): void {
    if (pointerGesture.current?.pointerId !== event.pointerId) return;
    pointerGesture.current = null;
    setPressFeedbackVisible(false);
  }

  function hidePressFeedbackOnPointerUp(
    event: PointerEvent<HTMLElement>
  ): void {
    if (pointerGesture.current?.pointerId === event.pointerId) {
      setPressFeedbackVisible(false);
    }
  }

  function activateUnlessDragging(event: MouseEvent<HTMLElement>): void {
    const gesture = pointerGesture.current;
    pointerGesture.current = null;
    if (disabled || targetIsInteractive(event.target)) return;
    const dragged = gesture !== null && (
      gesture.dragged ||
      movedBeyondTapTolerance(gesture, event.clientX, event.clientY)
    );
    if (dragged) {
      event.preventDefault();
      return;
    }
    activationButton.current?.focus({ preventScroll: true });
    activationButton.current?.click();
  }

  return (
    <article
      className={`column-workspace__item column-workspace__interactive-card${
        className === undefined ? "" : ` ${className}`
      }`}
      style={identityColor}
      aria-current={activation.selected ? "true" : undefined}
      data-pressed={pressFeedbackVisible ? "true" : undefined}
      onClick={activateUnlessDragging}
      onPointerCancel={cancelPointerGesture}
      onPointerDown={beginPointerGesture}
      onPointerLeave={hidePressFeedbackOnPointerLeave}
      onPointerMove={trackPointerGesture}
      onPointerUp={hidePressFeedbackOnPointerUp}
    >
      <button
        ref={activationButton}
        className="column-workspace__card-activation"
        data-card-activation
        type="button"
        aria-label={activation.label}
        aria-pressed={activation.selected}
        disabled={activation.disabled}
        onClick={(event) => {
          event.stopPropagation();
          showActivationFeedback();
          activation.onActivate();
        }}
      />
      <div className="column-workspace__card-content">{children}</div>
      {actions === undefined ? null : (
        <div className="column-workspace__actions">{actions}</div>
      )}
    </article>
  );
}

function movedBeyondTapTolerance(
  gesture: PointerGesture,
  clientX: number,
  clientY: number
): boolean {
  return Math.abs(clientX - gesture.clientX) > TAP_MOVEMENT_TOLERANCE_PX ||
    Math.abs(clientY - gesture.clientY) > TAP_MOVEMENT_TOLERANCE_PX;
}

function targetIsInteractive(target: EventTarget): boolean {
  return target instanceof Element && target.closest(
    "button, a, input, select, textarea"
  ) !== null;
}
