import "./disclosure-button.css";

/** The next action can still expand content that is already partially revealed. */
export function DisclosureButton({
  label,
  contentId,
  expanded,
  action,
  onClick
}: Readonly<{
  label: string;
  contentId: string;
  expanded: boolean;
  action: "expand" | "collapse";
  onClick: () => void;
}>) {
  return <button
    type="button"
    className="disclosure-button"
    aria-label={label}
    title={label}
    aria-controls={contentId}
    aria-expanded={expanded}
    onClick={onClick}
  >
    <svg aria-hidden="true" viewBox="0 0 16 16" data-action={action}>
      <path d="m4 6 4 4 4-4" />
    </svg>
  </button>;
}
