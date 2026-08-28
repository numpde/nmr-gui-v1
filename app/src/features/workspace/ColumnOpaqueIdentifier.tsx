import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";

export function ColumnOpaqueIdentifier({
  value,
  label,
  copy = "when-compacted"
}: {
  value: string;
  label: string;
  copy?: "always" | "when-compacted" | "never";
}) {
  return (
    <OpaqueIdentifier value={value} label={label} copy={copy} />
  );
}
