import "./api-about-link.css";

type ApiAboutLinkProps = Readonly<{ apiOrigin: string }>;

export function ApiAboutLink({ apiOrigin }: ApiAboutLinkProps) {
  return <a className="api-about-link" href={`${apiOrigin}/api/about/`}>About the NMR API</a>;
}
