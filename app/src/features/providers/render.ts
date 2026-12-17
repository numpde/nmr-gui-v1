type CatalogLink = Readonly<{ text: string; url: string }>;

type Provider = Readonly<{
  name: string;
  analysisKinds: readonly string[];
  description: string;
  links: readonly CatalogLink[];
  authors: string | null;
  year: string;
  publications: readonly CatalogLink[];
}>;

export type ProviderCatalog = Readonly<{
  updatedAt: string;
  integrated: readonly Provider[];
  candidates: readonly Provider[];
}>;

export function renderProviderCatalog(shell: string, catalog: ProviderCatalog): string {
  const groups = ["integrated", "candidates"] as const;
  for (const group of [...groups, "updated-at"]) {
    const marker = `<!-- provider-catalog:${group} -->`;
    const count = shell.split(marker).length - 1;
    if (count !== 1) {
      throw new Error(
        `Cannot render the provider catalog: the HTML shell contains ${count} copies of ${marker}; each insertion point must appear exactly once.`
      );
    }
  }
  let html = shell;
  for (const group of groups) {
    html = html.replace(`<!-- provider-catalog:${group} -->`, () =>
      catalog[group].map(renderProvider).join("\n")
    );
  }
  return html.replace("<!-- provider-catalog:updated-at -->", () =>
    `<time datetime="${escapeHtml(catalog.updatedAt)}">${escapeHtml(catalog.updatedAt.replace("T", " ").replace("Z", " UTC"))}</time> <span class="provider-updated-relative"></span>`
  );
}

function renderProvider(provider: Provider): string {
  const links = provider.links.map(link => `<li>${renderLink(provider.name, link)}</li>`).join("\n");
  const publications = provider.publications.map(link => renderLink(provider.name, link)).join("; ");
  const authors = provider.authors === null ? "" : `${escapeHtml(provider.authors)} `;
  const citation = publications === "" ? "" :
    `<p class="provider-publications">${authors}(${escapeHtml(provider.year)}). ${publications}.</p>`;
  return `<section>
  <h3>${escapeHtml(provider.name)}</h3>
  <p class="provider-analysis-kinds">${escapeHtml(provider.analysisKinds.join(" · "))}</p>
  <p>${escapeHtml(provider.description)}</p>
  ${citation}
  <ul class="provider-links">${links}</ul>
</section>`;
}

function renderLink(providerName: string, link: CatalogLink): string {
  const url = new URL(link.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(
      `Cannot render the provider catalog link ${JSON.stringify(link.text)} for ${JSON.stringify(providerName)}: URL ${JSON.stringify(link.url)} must use HTTP or HTTPS.`
    );
  }
  return `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" aria-description="Opens in a new tab" title="Opens in a new tab">${escapeHtml(link.text)}</a>`;
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
