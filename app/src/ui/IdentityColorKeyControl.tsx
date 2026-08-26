import {
  IDENTITY_COLOR_KEY_DEFAULT,
  IDENTITY_COLOR_KEY_PERIOD,
  normalizeIdentityColorKey
} from "./identity-color";
import { NumericPreferenceControl } from "./NumericPreferenceControl";

const COLOR_KEY_COARSE_STEP = 4;

export function IdentityColorKeyControl({
  value,
  onChange,
  onCommit
}: Readonly<{
  value: number;
  onChange: (value: number) => void;
  onCommit?: (value?: number) => void;
}>) {
  return <NumericPreferenceControl
    value={value}
    minimum={IDENTITY_COLOR_KEY_DEFAULT}
    maximum={IDENTITY_COLOR_KEY_PERIOD - 1}
    coarseStep={COLOR_KEY_COARSE_STEP}
    dragPixelsPerStep={1}
    orientation="vertical"
    label="Card color key"
    title="Change card colors: scroll or drag"
    normalize={normalizeIdentityColorKey}
    onChange={onChange}
    {...(onCommit === undefined ? {} : { onCommit })}
  >
    <ColorPaletteIcon />
  </NumericPreferenceControl>;
}

function ColorPaletteIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d="M12 3a9 9 0 0 0 0 18h1.2a1.8 1.8 0 0 0 1.2-3.1 1.8 1.8 0 0 1 1.2-3.1H18A3 3 0 0 0 21 12a9 9 0 0 0-9-9Z" />
    <circle cx="7.5" cy="11.5" r="1" />
    <circle cx="10" cy="7.5" r="1" />
    <circle cx="15" cy="7.5" r="1" />
  </svg>;
}
