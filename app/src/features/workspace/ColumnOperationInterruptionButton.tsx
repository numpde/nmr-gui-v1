import { SymbolButton } from "../../ui/SymbolButton";

export function ColumnOperationInterruptionButton({
  label,
  onClick
}: Readonly<{
  label: string;
  onClick: () => void;
}>) {
  return <SymbolButton
    label={label}
    symbol={<StopOperationIcon />}
    busy={false}
    disabled={false}
    onClick={onClick}
  />;
}

function StopOperationIcon() {
  return <svg viewBox="0 0 24 24">
    <rect x="7" y="7" width="10" height="10" rx="1" />
  </svg>;
}
