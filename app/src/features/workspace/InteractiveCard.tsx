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

type CardActivation =
  | Readonly<{
      kind: "selection";
      label: string;
      disabled: boolean;
      selected: boolean;
      onActivate: () => void;
    }>
  | Readonly<{
      kind: "new-tab";
      label: string;
      href: string;
    }>;

export function InteractiveCard({
  actions,
  activation,
  children
}: Readonly<{
  actions?: ReactNode;
  activation: CardActivation;
  children: ReactNode;
}>) {
  const activationButton = useRef<HTMLButtonElement>(null);
  const activationLink = useRef<HTMLAnchorElement>(null);
  const pointerGesture = useRef<PointerGesture | null>(null);
  const [pressed, setPressed] = useState(false);
  const disabled = activation.kind === "selection" && activation.disabled;

  function rememberPointerOrigin(event: PointerEvent<HTMLElement>): void {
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

  function rememberPointerMovement(event: PointerEvent<HTMLElement>): void {
    const gesture = pointerGesture.current;
    if (gesture === null || gesture.pointerId !== event.pointerId) return;
    if (
      Math.abs(event.clientX - gesture.clientX) > 4 ||
      Math.abs(event.clientY - gesture.clientY) > 4
    ) gesture.moved = true;
  }

  function rememberPointerLeave(event: PointerEvent<HTMLElement>): void {
    if (pointerGesture.current?.pointerId === event.pointerId) {
      pointerGesture.current.moved = true;
      setPressed(false);
    }
  }

  function cancelPointerGesture(event: PointerEvent<HTMLElement>): void {
    if (pointerGesture.current?.pointerId !== event.pointerId) return;
    pointerGesture.current = null;
    setPressed(false);
  }

  function releasePointerPress(event: PointerEvent<HTMLElement>): void {
    if (pointerGesture.current?.pointerId === event.pointerId) setPressed(false);
  }

  function activateUnlessDragging(event: MouseEvent<HTMLElement>): void {
    if (targetIsInteractive(event.target)) return;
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
    const control = activation.kind === "selection"
      ? activationButton.current
      : activationLink.current;
    control?.focus({ preventScroll: true });
    control?.click();
  }

  return (
    <article
      className="column-workspace__item column-workspace__interactive-card"
      aria-current={
        activation.kind === "selection" && activation.selected
          ? "true"
          : undefined
      }
      data-pressed={pressed ? "true" : undefined}
      onClick={activateUnlessDragging}
      onPointerCancel={cancelPointerGesture}
      onPointerDown={rememberPointerOrigin}
      onPointerLeave={rememberPointerLeave}
      onPointerMove={rememberPointerMovement}
      onPointerUp={releasePointerPress}
    >
      {activation.kind === "selection" ? (
        <button
          ref={activationButton}
          className="column-workspace__card-activation"
          type="button"
          aria-label={activation.label}
          aria-pressed={activation.selected}
          disabled={activation.disabled}
          onClick={(event) => {
            event.stopPropagation();
            activation.onActivate();
          }}
        />
      ) : (
        <a
          ref={activationLink}
          className="column-workspace__card-activation"
          href={activation.href}
          target="_blank"
          rel="noopener"
          aria-label={activation.label}
          onClick={(event) => event.stopPropagation()}
        />
      )}
      <div className="column-workspace__card-content">{children}</div>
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
