import "./compact-icon-control.css";

export function IconLink({ href, label }: Readonly<{ href: string; label: string }>) {
  return <a className="icon-link" href={href} aria-label={label} title={label} draggable={false}>
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="m9 15 6-6M11 6l1-1a5 5 0 0 1 7 7l-3 3a5 5 0 0 1-7 0M13 18l-1 1a5 5 0 0 1-7-7l3-3a5 5 0 0 1 7 0" />
    </svg>
  </a>;
}
