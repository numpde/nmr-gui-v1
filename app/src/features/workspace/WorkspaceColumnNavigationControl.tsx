import { useRef } from "react";

import { usePreferenceWheel } from "../../ui/use-preference-wheel";

export function WorkspaceColumnNavigationControl({
  enabled,
  onChange
}: Readonly<{
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}>) {
  const control = useRef<HTMLButtonElement>(null);
  usePreferenceWheel(control, (direction) => onChange(direction > 0));

  return (
    <button
      ref={control}
      className="preference-control workspace-column-navigation-control"
      type="button"
      aria-label="Automatically reveal relevant columns"
      aria-pressed={enabled}
      title={`Automatic column reveal: ${enabled ? "on" : "off"}`}
      onClick={() => onChange(!enabled)}
    >
      <ColumnNavigationIcon enabled={enabled} />
    </button>
  );
}

function ColumnNavigationIcon({ enabled }: Readonly<{ enabled: boolean }>) {
  return <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d="M4 5v14M20 5v14M7 12h10M14 9l3 3-3 3" />
    {enabled ? null : <path d="M5 4l14 16" />}
  </svg>;
}
