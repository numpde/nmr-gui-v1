import { createRoot } from "react-dom/client";
import { ACTION_SYMBOL_PATHS, SymbolButton } from "/src/ui/SymbolButton";
import { STATUS_MARK_PATHS, StatusMark, type StatusMarkKind } from "/src/ui/StatusDisplay";

export function show() {
  const host = document.createElement("div");
  host.id = "icon-gallery";
  document.body.append(host);
  createRoot(host).render(<>
    {Object.keys(STATUS_MARK_PATHS).map(kind => <StatusMark key={kind} kind={kind as StatusMarkKind} />)}
    {Object.keys(ACTION_SYMBOL_PATHS).map(symbol => <SymbolButton key={symbol} label={`Action ${symbol}`}
      symbol={symbol as keyof typeof ACTION_SYMBOL_PATHS} busy={false} disabled={false} onClick={() => {}} />)}
  </>);
  return Object.keys(STATUS_MARK_PATHS).length + Object.keys(ACTION_SYMBOL_PATHS).length;
}
