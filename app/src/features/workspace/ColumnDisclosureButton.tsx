export function ColumnDisclosureButton({
  label,
  text,
  controls,
  expanded,
  onClick
}: Readonly<{
  label: string;
  text: "More" | "Less";
  controls: string;
  expanded?: boolean;
  onClick: () => void;
}>) {
  return <button
    type="button"
    className="column-inline-disclosure__toggle"
    aria-label={label}
    aria-controls={controls}
    {...(expanded === undefined ? {} : { "aria-expanded": expanded })}
    onClick={onClick}
  >{text}</button>;
}
