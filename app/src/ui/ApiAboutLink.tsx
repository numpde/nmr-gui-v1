import "./preference-controls.css";

type ApiAboutLinkProps = Readonly<{ apiOrigin: string }>;

export function ApiAboutLink({ apiOrigin }: ApiAboutLinkProps) {
  return <a className="preference-control" href={`${apiOrigin}/api/about/`}
    target="_blank" rel="noopener noreferrer"
    title="About the NMR API" aria-label="About the NMR API (opens in a new tab)">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m7 7-5 5 5 5m10-10 5 5-5 5m-4-12-2 14" />
    </svg>
  </a>;
}
