import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef
} from "react";

import {
  IDENTITY_COLOR_KEY_DEFAULT,
  IDENTITY_COLOR_KEY_PERIOD,
  normalizeIdentityColorKey
} from "./identity-color";
import "./identity-color.css";

const COLOR_KEY_COARSE_STEP = 4;

type ColorKeyDrag = Readonly<{
  pointerId: number;
  startKey: number;
  startY: number;
}>;

type LatestColorKeyRequest = Readonly<{
  key: number;
  onChange: (value: number) => void;
}>;

export function IdentityColorKeyControl({
  value,
  onChange
}: Readonly<{
  value: number;
  onChange: (value: number) => void;
}>) {
  const control = useRef<HTMLDivElement>(null);
  const latestRequest = useRef<LatestColorKeyRequest>({ key: value, onChange });
  const drag = useRef<ColorKeyDrag | null>(null);

  useLayoutEffect(() => {
    latestRequest.current = { key: value, onChange };
  }, [onChange, value]);

  const requestKey = useCallback((nextKey: number) => {
    const request = latestRequest.current;
    const key = normalizeIdentityColorKey(nextKey);
    latestRequest.current = { key, onChange: request.onChange };
    request.onChange(key);
  }, []);

  useEffect(() => {
    const element = control.current;
    if (element === null) return;
    function changeWithWheel(event: WheelEvent): void {
      if (event.deltaY === 0) return;
      event.preventDefault();
      requestKey(
        latestRequest.current.key +
        Math.sign(event.deltaY) * COLOR_KEY_COARSE_STEP
      );
    }
    element.addEventListener("wheel", changeWithWheel, { passive: false });
    return () => element.removeEventListener("wheel", changeWithWheel);
  }, [requestKey]);

  function beginDrag(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || !event.isPrimary) return;
    drag.current = {
      pointerId: event.pointerId,
      startKey: latestRequest.current.key,
      startY: event.clientY
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function continueDrag(event: PointerEvent<HTMLDivElement>): void {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    requestKey(
      current.startKey + current.startY - event.clientY
    );
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  }

  function changeWithKeyboard(event: KeyboardEvent<HTMLDivElement>): void {
    const nextKey = colorKeyForKeyboardInput(
      event.key,
      latestRequest.current.key
    );
    if (nextKey === undefined) return;
    event.preventDefault();
    requestKey(nextKey);
  }

  return (
    <div
      ref={control}
      className="identity-color-key-control"
      role="slider"
      tabIndex={0}
      aria-label="Card color key"
      aria-orientation="vertical"
      aria-valuemin={IDENTITY_COLOR_KEY_DEFAULT}
      aria-valuemax={IDENTITY_COLOR_KEY_PERIOD - 1}
      aria-valuenow={value}
      title="Change card colors: scroll or drag"
      onKeyDown={changeWithKeyboard}
      onLostPointerCapture={finishDrag}
      onPointerCancel={finishDrag}
      onPointerDown={beginDrag}
      onPointerMove={continueDrag}
      onPointerUp={finishDrag}
    >
      <ColorPaletteIcon />
    </div>
  );
}

function colorKeyForKeyboardInput(
  key: string,
  currentKey: number
): number | undefined {
  if (key === "ArrowUp" || key === "ArrowRight") {
    return Math.min(currentKey + 1, IDENTITY_COLOR_KEY_PERIOD - 1);
  }
  if (key === "ArrowDown" || key === "ArrowLeft") {
    return Math.max(currentKey - 1, IDENTITY_COLOR_KEY_DEFAULT);
  }
  if (key === "PageUp") {
    return Math.min(
      currentKey + COLOR_KEY_COARSE_STEP,
      IDENTITY_COLOR_KEY_PERIOD - 1
    );
  }
  if (key === "PageDown") {
    return Math.max(
      currentKey - COLOR_KEY_COARSE_STEP,
      IDENTITY_COLOR_KEY_DEFAULT
    );
  }
  if (key === "Home") return IDENTITY_COLOR_KEY_DEFAULT;
  if (key === "End") return IDENTITY_COLOR_KEY_PERIOD - 1;
  return undefined;
}

function ColorPaletteIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M12 3a9 9 0 0 0 0 18h1.2a1.8 1.8 0 0 0 1.2-3.1 1.8 1.8 0 0 1 1.2-3.1H18A3 3 0 0 0 21 12a9 9 0 0 0-9-9Z" />
      <circle cx="7.5" cy="11.5" r="1" />
      <circle cx="10" cy="7.5" r="1" />
      <circle cx="15" cy="7.5" r="1" />
    </svg>
  );
}
