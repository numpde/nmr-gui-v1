import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef
} from "react";

import "./preference-controls.css";

type NumericPreferenceRequest = Readonly<{
  value: number;
  normalize: (value: number) => number;
  onChange: (value: number) => void;
  onCommit?: (value?: number) => void;
}>;

type NumericPreferenceDrag = Readonly<{
  pointerId: number;
  startCoordinate: number;
  startValue: number;
}>;

export function NumericPreferenceControl({
  value,
  minimum,
  maximum,
  coarseStep,
  dragPixelsPerStep,
  orientation,
  label,
  title,
  normalize,
  onChange,
  onCommit,
  ariaValueText,
  children
}: Readonly<{
  value: number;
  minimum: number;
  maximum: number;
  coarseStep: number;
  dragPixelsPerStep: number;
  orientation: "horizontal" | "vertical";
  label: string;
  title: string;
  normalize: (value: number) => number;
  onChange: (value: number) => void;
  onCommit?: (value?: number) => void;
  ariaValueText?: string;
  children: ReactNode;
}>) {
  const control = useRef<HTMLDivElement>(null);
  const latest = useRef<NumericPreferenceRequest>({
    value,
    normalize,
    onChange,
    ...(onCommit === undefined ? {} : { onCommit })
  });
  const requestedValue = useRef(value);
  const animationFrame = useRef<number | null>(null);
  const drag = useRef<NumericPreferenceDrag | null>(null);

  useLayoutEffect(() => {
    const previous = latest.current;
    const commitDestinationChanged = previous.onCommit !== onCommit;
    if (
      previous.value !== value ||
      commitDestinationChanged
    ) {
      if (animationFrame.current !== null) {
        cancelAnimationFrame(animationFrame.current);
        animationFrame.current = null;
        if (commitDestinationChanged) {
          previous.onCommit?.(requestedValue.current);
        }
      }
      const activeDrag = drag.current;
      drag.current = null;
      const element = control.current;
      if (
        activeDrag !== null &&
        typeof element?.hasPointerCapture === "function" &&
        element.hasPointerCapture(activeDrag.pointerId)
      ) {
        element.releasePointerCapture(activeDrag.pointerId);
      }
      requestedValue.current = value;
    }
    latest.current = {
      value,
      normalize,
      onChange,
      ...(onCommit === undefined ? {} : { onCommit })
    };
  }, [normalize, onChange, onCommit, value]);

  useLayoutEffect(() => () => {
    if (animationFrame.current === null) return;
    cancelAnimationFrame(animationFrame.current);
    animationFrame.current = null;
    latest.current.onCommit?.(requestedValue.current);
  }, []);

  const publishRequestedValue = useCallback(() => {
    animationFrame.current = null;
    const request = latest.current;
    const nextValue = requestedValue.current;
    if (request.value === nextValue) return;
    latest.current = { ...request, value: nextValue };
    request.onChange(nextValue);
  }, []);

  const requestValue = useCallback((nextValue: number) => {
    const normalized = latest.current.normalize(nextValue);
    if (requestedValue.current === normalized) return;
    requestedValue.current = normalized;
    if (animationFrame.current !== null) return;
    animationFrame.current = requestAnimationFrame(publishRequestedValue);
  }, [publishRequestedValue]);

  const commitRequestedValue = useCallback(() => {
    if (animationFrame.current !== null) {
      cancelAnimationFrame(animationFrame.current);
      publishRequestedValue();
    }
    latest.current.onCommit?.();
  }, [publishRequestedValue]);

  useEffect(() => {
    const element = control.current;
    if (element === null) return;
    function changeWithWheel(event: WheelEvent): void {
      if (event.deltaY === 0) return;
      event.preventDefault();
      requestValue(
        requestedValue.current + Math.sign(event.deltaY) * coarseStep
      );
    }
    element.addEventListener("wheel", changeWithWheel, { passive: false });
    return () => element.removeEventListener("wheel", changeWithWheel);
  }, [coarseStep, requestValue]);

  useEffect(() => {
    window.addEventListener("pagehide", commitRequestedValue);
    return () => window.removeEventListener("pagehide", commitRequestedValue);
  }, [commitRequestedValue]);

  function beginDrag(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || !event.isPrimary) return;
    drag.current = {
      pointerId: event.pointerId,
      startCoordinate: pointerCoordinate(event, orientation),
      startValue: requestedValue.current
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function continueDrag(event: PointerEvent<HTMLDivElement>): void {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const distance = pointerCoordinate(event, orientation) -
      current.startCoordinate;
    const directedDistance = orientation === "vertical" ? -distance : distance;
    requestValue(
      current.startValue + Math.round(directedDistance / dragPixelsPerStep)
    );
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    commitRequestedValue();
  }

  function changeWithKeyboard(event: KeyboardEvent<HTMLDivElement>): void {
    const operation = keyboardOperation(event.key);
    if (operation === undefined) return;
    const nextValue = keyboardValue(
      operation,
      requestedValue.current,
      minimum,
      maximum,
      coarseStep
    );
    event.preventDefault();
    requestValue(nextValue);
  }

  function commitKeyboardChange(event: KeyboardEvent<HTMLDivElement>): void {
    if (keyboardOperation(event.key) === undefined) return;
    commitRequestedValue();
  }

  return <div
    ref={control}
    className="preference-control numeric-preference-control"
    data-orientation={orientation}
    role="slider"
    tabIndex={0}
    aria-label={label}
    aria-orientation={orientation}
    aria-valuemin={minimum}
    aria-valuemax={maximum}
    aria-valuenow={value}
    {...(ariaValueText === undefined
      ? {}
      : { "aria-valuetext": ariaValueText })}
    title={title}
    onKeyDown={changeWithKeyboard}
    onKeyUp={commitKeyboardChange}
    onLostPointerCapture={finishDrag}
    onPointerCancel={finishDrag}
    onPointerDown={beginDrag}
    onPointerMove={continueDrag}
    onPointerUp={finishDrag}
  >{children}</div>;
}

function pointerCoordinate(
  event: PointerEvent<HTMLDivElement>,
  orientation: "horizontal" | "vertical"
): number {
  return orientation === "horizontal" ? event.clientX : event.clientY;
}

type KeyboardOperation =
  | "increase"
  | "decrease"
  | "coarse-increase"
  | "coarse-decrease"
  | "minimum"
  | "maximum";

function keyboardOperation(key: string): KeyboardOperation | undefined {
  if (key === "ArrowUp" || key === "ArrowRight") return "increase";
  if (key === "ArrowDown" || key === "ArrowLeft") return "decrease";
  if (key === "PageUp") return "coarse-increase";
  if (key === "PageDown") return "coarse-decrease";
  if (key === "Home") return "minimum";
  if (key === "End") return "maximum";
  return undefined;
}

function keyboardValue(
  operation: KeyboardOperation,
  value: number,
  minimum: number,
  maximum: number,
  coarseStep: number
): number {
  if (operation === "increase") return Math.min(value + 1, maximum);
  if (operation === "decrease") return Math.max(value - 1, minimum);
  if (operation === "coarse-increase") {
    return Math.min(value + coarseStep, maximum);
  }
  if (operation === "coarse-decrease") {
    return Math.max(value - coarseStep, minimum);
  }
  return operation === "minimum" ? minimum : maximum;
}
