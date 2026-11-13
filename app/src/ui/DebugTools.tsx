import { Menu } from "@base-ui/react/menu";
import { useEffect, useState } from "react";
import { CapAlignedSymbol } from "./CapAlignedSymbol";

type ClickMapBridge = { readonly enabled: boolean; setEnabled(enabled: boolean): void };

function clickMapBridge(): ClickMapBridge | undefined {
  return (window as Window & { __nmrClickMapBridge?: ClickMapBridge }).__nmrClickMapBridge;
}

export function DebugTools() {
  const [revealed, setRevealed] = useState(false);
  const [bridge, setBridge] = useState(clickMapBridge);
  const [enabled, setEnabled] = useState(() => clickMapBridge()?.enabled ?? false);

  useEffect(() => {
    const shifts = new Set<string>();
    function keydown(event: KeyboardEvent) {
      if (event.code === "KeyD" && event.ctrlKey && event.altKey && event.shiftKey && !event.metaKey && !event.repeat) {
        event.preventDefault();
        setRevealed(true);
        return;
      }
      if (event.code !== "ShiftLeft" && event.code !== "ShiftRight") return;
      shifts.add(event.code);
      if (shifts.size === 2) setRevealed(true);
    }
    function keyup(event: KeyboardEvent) { shifts.delete(event.code); }
    function clear() { shifts.clear(); }
    function updateBridge() {
      const current = clickMapBridge();
      setBridge(current);
      setEnabled(current?.enabled ?? false);
    }
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", clear);
    window.addEventListener("nmr-click-map-change", updateBridge);
    updateBridge();
    return () => {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", clear);
      window.removeEventListener("nmr-click-map-change", updateBridge);
    };
  }, []);

  if (!revealed) return null;
  return <Menu.Root>
    <Menu.Trigger className="preference-control" aria-label="Debug tools" title="Debug tools">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8h8v8a4 4 0 0 1-8 0V8ZM9 8V6a3 3 0 0 1 6 0v2M5 10h3m8 0h3M5 15h3m8 0h3M12 8v12" /></svg>
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Positioner className="debug-menu-positioner" side="top" align="start" sideOffset={8}>
        <Menu.Popup className="debug-menu">
          <Menu.CheckboxItem className="debug-menu-item" checked={enabled} disabled={bridge === undefined}
            onCheckedChange={checked => bridge?.setEnabled(checked)}>
            <Menu.CheckboxItemIndicator keepMounted className="debug-menu-check"><CapAlignedSymbol><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" /></svg></CapAlignedSymbol></Menu.CheckboxItemIndicator>
            <span>Click map</span>
          </Menu.CheckboxItem>
          {bridge === undefined ? <div className="debug-menu-help">Run <code>node app/scripts/cdp-click-map.mjs</code> to connect the click map.</div> : null}
        </Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  </Menu.Root>;
}
