import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState
} from "react";

type PointerGesture = {
  clientX: number;
  clientY: number;
  moved: boolean;
  pointerId: number;
};

export function SelectableCard({
  actions,
  activationLabel,
  children,
  disabled,
  onActivate,
  selected
}: Readonly<{
  actions?: ReactNode;
  activationLabel: string;
  children: ReactNode;
  disabled: boolean;
  onActivate: () => void;
  selected: boolean;
}>) {
  const activationButton = useRef<HTMLButtonElement>(null);
  const pointerGesture = useRef<PointerGesture | null>(null);
  const [pressed, setPressed] = useState(false);

  function rememberPointerOrigin(event: PointerEvent<HTMLDivElement>): void {
    if (
      event.button !== 0 ||
      event.isPrimary === false ||
      disabled ||
      targetIsInteractive(event.target)
    ) return;
    pointerGesture.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      moved: false,
      pointerId: event.pointerId
    };
    setPressed(true);
  }

  function rememberPointerMovement(event: PointerEvent<HTMLDivElement>): void {
    const gesture = pointerGesture.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) return;
    if (
      Math.abs(event.clientX - gesture.clientX) > 4 ||
      Math.abs(event.clientY - gesture.clientY) > 4
    ) gesture.moved = true;
  }

  function rememberPointerLeave(event: PointerEvent<HTMLDivElement>): void {
    if (pointerGesture.current?.pointerId === event.pointerId) {
      pointerGesture.current.moved = true;
      setPressed(false);
    }
  }

  function cancelPointerGesture(event: PointerEvent<HTMLDivElement>): void {
    if (pointerGesture.current?.pointerId !== event.pointerId) return;
    pointerGesture.current = null;
    setPressed(false);
  }

  function releasePointerPress(event: PointerEvent<HTMLDivElement>): void {
    if (pointerGesture.current?.pointerId === event.pointerId) setPressed(false);
  }

  function activateUnlessDragging(event: MouseEvent<HTMLDivElement>): void {
    if (disabled || targetIsInteractive(event.target)) return;
    const gesture = pointerGesture.current;
    pointerGesture.current = null;
    const moved = gesture !== null && (
      gesture.moved ||
      Math.abs(event.clientX - gesture.clientX) > 4 ||
      Math.abs(event.clientY - gesture.clientY) > 4
    );
    if (moved) {
      event.preventDefault();
      return;
    }
    activationButton.current?.focus({ preventScroll: true });
    onActivate();
  }

  return (
    <article
      className="column-workspace__item column-workspace__selectable-card"
      aria-current={selected ? "true" : undefined}
      data-disabled={disabled ? "true" : undefined}
      data-pressed={pressed ? "true" : undefined}
    >
      <button
        ref={activationButton}
        className="column-workspace__card-activation"
        type="button"
        aria-label={activationLabel}
        aria-pressed={selected}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          onActivate();
        }}
      />
      <div
        className="column-workspace__card-content"
        onClick={activateUnlessDragging}
        onPointerCancel={cancelPointerGesture}
        onPointerDown={rememberPointerOrigin}
        onPointerLeave={rememberPointerLeave}
        onPointerMove={rememberPointerMovement}
        onPointerUp={releasePointerPress}
      >
        {children}
      </div>
      {actions === undefined ? null : (
        <div className="column-workspace__actions">{actions}</div>
      )}
    </article>
  );
}

function targetIsInteractive(target: EventTarget): boolean {
  return target instanceof Element && target.closest(
    "button, a, input, select, textarea"
  ) !== null;
}
