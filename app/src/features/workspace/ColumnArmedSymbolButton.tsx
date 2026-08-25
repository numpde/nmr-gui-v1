import type { ReactNode } from "react";

import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";

type ColumnArmedSymbolButtonSharedProps = Readonly<{
  label: string;
  confirmationLabel: string;
  symbol: ReactNode;
  onConfirm: () => void;
  blocked?: boolean;
  disabled?: boolean;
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
  ...action
}: ColumnArmedSymbolButtonProps) {
  return <ArmedDestructiveAction
    {...action}
    className="column-workspace__symbol-action"
    showLabelTooltip
  >
    <span aria-hidden="true">{symbol}</span>
  </ArmedDestructiveAction>;
}
