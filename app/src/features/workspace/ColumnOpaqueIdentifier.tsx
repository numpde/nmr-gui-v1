import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";

export function ColumnOpaqueIdentifier({
  value,
  label,
  copy = "always"
}: {
  value: string;
  label: string;
  copy?: "always" | "never";
}) {
  return (
    <OpaqueIdentifier value={value} label={label} copy={copy} />
  );
}
