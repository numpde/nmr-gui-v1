import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState
} from "react";

import type { CardReference } from "../../ui/ReferencePopover";
import type { IdentityColorStyle } from "../../ui/identity-color";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import {
  DetailCardHeader
} from "../../ui/DetailCardHeader";

type PointerGesture = {
  clientX: number;
  clientY: number;
  dragged: boolean;
  pointerId: number;
};

type ScheduledFeedbackClear =
  | { phase: "render-opportunity"; handle: number }
  | { phase: "visible-duration"; handle: number };

const ACTIVATION_FEEDBACK_DURATION_MS = 100;
const TAP_MOVEMENT_TOLERANCE_PX = 4;

export type InteractiveCardActivation =
  Readonly<{
    label: string;
    disabled: boolean;
    selected: boolean;
    onActivate: () => void;
    /** A selection card uses its existing checkbox as the sole activation control. */
    selectionControl?: RefObject<HTMLInputElement>;
  }>;

export function InteractiveCard({
  actions,
  activation,
  className,
  children,
  heading,
  headingAccessory,
  reference,
  identityColor,
  id
}: Readonly<{
  actions?: ReactNode;
  activation: InteractiveCardActivation;
  className?: string;
  children?: ReactNode;
  heading: ReactNode;
  headingAccessory?: ReactNode;
  reference: CardReference | null;
  identityColor?: IdentityColorStyle;
  id?: string;
}>) {
  const activationButton = useRef<HTMLButtonElement>(null);
  const scheduledFeedbackClear = useRef<ScheduledFeedbackClear | null>(null);
  const pointerGesture = useRef<PointerGesture | null>(null);
  const [pressFeedbackVisible, setPressFeedbackVisible] = useState(false);
  const disabled = activation.disabled;

  useEffect(() => {
    return cancelScheduledFeedbackClear;
  }, []);

  function cancelScheduledFeedbackClear(): void {
    const scheduledClear = scheduledFeedbackClear.current;
    scheduledFeedbackClear.current = null;
    if (scheduledClear === null) return;
    if (scheduledClear.phase === "render-opportunity") {
      window.cancelAnimationFrame(scheduledClear.handle);
      return;
    }
    window.clearTimeout(scheduledClear.handle);
  }

  function showActivationFeedback(): void {
    cancelScheduledFeedbackClear();
    setPressFeedbackVisible(true);
    scheduledFeedbackClear.current = {
      phase: "render-opportunity",
      handle: window.requestAnimationFrame(() => {
        scheduledFeedbackClear.current = {
          phase: "visible-duration",
          handle: window.setTimeout(() => {
            scheduledFeedbackClear.current = null;
            setPressFeedbackVisible(false);
          }, ACTIVATION_FEEDBACK_DURATION_MS)
        };
      })
    };
  }

  function activateCard(): void {
    showActivationFeedback();
    activation.onActivate();
  }

  function beginPointerGesture(event: PointerEvent<HTMLElement>): void {
    if (
      event.button !== 0 ||
      event.isPrimary === false
    ) return;
    cancelScheduledFeedbackClear();
    pointerGesture.current = null;
    if (disabled || targetBlocksCardActivation(event.target)) {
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
    if (disabled || event.detail > 1 || targetBlocksCardActivation(event.target)) return;
    const dragged = gesture !== null && (
      gesture.dragged ||
      movedBeyondTapTolerance(gesture, event.clientX, event.clientY)
    );
    if (dragged) {
      event.preventDefault();
      return;
    }
    const control = activation.selectionControl === undefined
      ? activationButton.current : activation.selectionControl.current;
    control?.focus({ preventScroll: true });
    // Activate directly so the workspace can distinguish pointer from keyboard use.
    activateCard();
  }

  return (
    <DetailCard
      reference={reference}
      id={id}
      tabIndex={id === undefined ? undefined : -1}
      className={`column-workspace__interactive-card${
        className === undefined ? "" : ` ${className}`
      }`}
      style={identityColor}
      aria-current={activation.selectionControl === undefined && activation.selected ? "true" : undefined}
      data-card-selection={activation.selectionControl === undefined ? undefined : "true"}
      data-card-disabled={disabled ? "true" : undefined}
      data-pressed={pressFeedbackVisible ? "true" : undefined}
      onClick={activateUnlessDragging}
      onPointerCancel={cancelPointerGesture}
      onPointerDown={beginPointerGesture}
      onPointerLeave={hidePressFeedbackOnPointerLeave}
      onPointerMove={trackPointerGesture}
      onPointerUp={hidePressFeedbackOnPointerUp}
    >
      {activation.selectionControl === undefined ? <button
        ref={activationButton}
        className="column-workspace__card-activation"
        data-card-activation
        type="button"
        aria-label={activation.label}
        title={activation.label}
        aria-pressed={activation.selected}
        disabled={activation.disabled}
        onClick={(event) => {
          event.stopPropagation();
          if (event.detail > 1) return;
          activateCard();
        }}
      /> : null}
      <DetailCardContent className="column-workspace__card-content">
        <DetailCardHeader
          accessory={headingAccessory}
          actions={actions}
        >
          {heading}
        </DetailCardHeader>
        {children}
      </DetailCardContent>
    </DetailCard>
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

function targetBlocksCardActivation(target: EventTarget): boolean {
  return target instanceof Element && target.closest(
    "button, a, input, label, select, summary, textarea, [data-card-actions]"
  ) !== null;
}
