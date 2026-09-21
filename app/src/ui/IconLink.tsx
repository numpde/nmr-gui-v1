import "./compact-icon-control.css";

export function IconLink({ href, label, title = label }: Readonly<{ href: string; label: string; title?: string }>) {
  return <a className="icon-link" href={href} aria-label={label} title={title} draggable={false}>
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  </a>;
}
