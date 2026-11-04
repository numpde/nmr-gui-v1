import { useRef, useSyncExternalStore, type MouseEvent } from "react";
import { SymbolButton } from "../../ui/SymbolButton";
import { REFRESH_DOUBLE_ACTIVATION_MS, type RefreshableResource } from "./refreshable-resource";
import "./resource-refresh-button.css";

export function ResourceRefreshButton({ resource, label, busy, disabled, blocked = false, className, "aria-describedby": describedBy }: Readonly<{
  resource: RefreshableResource;
  label: string;
  busy: boolean;
  disabled: boolean;
  className?: string;
  blocked?: boolean;
  "aria-describedby"?: string;
}>) {
  const session = useSyncExternalStore(resource.subscribe, resource.read, resource.read);
  const lastActivation = useRef<{ resource: RefreshableResource; time: number; modality: string } | null>(null);
  const blockedNow = blocked && session.status === "idle";
  const watching = session.status === "watching";
  const completion = resource.watchCompletion === "change" ? ", until data changes" : "";

  function activate(event: MouseEvent<HTMLButtonElement>): void {
    const current = resource.read();
    if (current.status === "watching" && performance.now() < current.deadline) {
      resource.stop(); lastActivation.current = null; return;
    }
    const modality = event.detail === 0 ? "keyboard" : "pointer";
    const previous = lastActivation.current;
    const now = performance.now();
    if (modality === "pointer" && current.status === "arming" && previous?.resource === resource && previous.modality === modality &&
        now - previous.time < REFRESH_DOUBLE_ACTIVATION_MS) {
      lastActivation.current = null;
      resource.watch();
    } else {
      lastActivation.current = { resource, time: now, modality };
      resource.refresh();
    }
  }

  return <SymbolButton
    className={`resource-refresh-button${className === undefined ? "" : ` ${className}`}`}
    label={label}
    tooltip={watching
      ? `${label}: refreshing every 10 seconds for up to 60 seconds${completion}. Select to stop.`
      : `${label}. Double-click or double-tap to refresh every 10 seconds for up to 60 seconds${completion}. Keyboard: Shift+Enter.`}
    aria-description={watching
      ? "Automatic refresh is on. Select to stop."
      : `Double-click, double-tap, or press Shift+Enter for automatic refresh, every 10 seconds for up to 60 seconds${completion}.`}
    aria-pressed={watching}
    aria-busy={busy}
    symbol="↻"
    busy={false}
    disabled={disabled && session.status === "idle"}
    aria-describedby={describedBy}
    {...(blockedNow ? { blocked: true } as const : { onClick: activate })}
    onKeyDown={(event) => {
      if (blockedNow && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); return; }
      if (event.repeat && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault(); return;
      }
      if (event.key === "Enter" && event.shiftKey) {
        event.preventDefault();
        lastActivation.current = null;
        if (resource.read().status === "watching") resource.stop();
        else { resource.refresh(); resource.watch(); }
      }
    }}
  />;
}
