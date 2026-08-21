import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";

export function ColumnOpaqueIdentifier({
  value,
  label
}: {
  value: string;
  label: string;
}) {
  return (
    <OpaqueIdentifier value={value} label={label} copy="when-compacted" />
  );
}
