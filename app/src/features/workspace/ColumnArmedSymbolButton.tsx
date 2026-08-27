import type { ReactNode } from "react";

import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { ColumnActionSymbol } from "./ColumnSymbolButton";

type ColumnArmedSymbolButtonSharedProps = Readonly<{
  label: string;
  confirmationLabel: string;
  symbol: ReactNode;
  onConfirm: () => void;
  blocked?: boolean;
  disabled?: boolean;
  busy?: boolean;
  "aria-describedby"?: string | undefined;
}>;

type ColumnArmedSymbolButtonProps = ColumnArmedSymbolButtonSharedProps & (
  | Readonly<{
      armed?: undefined;
      onArm?: undefined;
      onDisarm?: undefined;
    }>
  | Readonly<{
      armed: boolean;
      onArm: () => void;
      onDisarm: () => void;
    }>
);

export function ColumnArmedSymbolButton({
  symbol,
  busy = false,
  ...action
}: ColumnArmedSymbolButtonProps) {
  return <ArmedDestructiveAction
    {...action}
    busy={busy}
    className="column-workspace__symbol-action"
    showLabelTooltip
  >
    <ColumnActionSymbol busy={busy} symbol={symbol} />
  </ArmedDestructiveAction>;
}
