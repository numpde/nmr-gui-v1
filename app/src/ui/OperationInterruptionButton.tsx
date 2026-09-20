import { SymbolButton } from "./SymbolButton";

export function OperationInterruptionButton({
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

export function StopOperationIcon() {
  return <svg viewBox="0 0 24 24">
    <rect x="7" y="7" width="10" height="10" rx="1" />
  </svg>;
}

export function PauseOperationIcon() {
  return <svg viewBox="0 0 24 24">
    <path d="M9 6v12M15 6v12" />
  </svg>;
}
