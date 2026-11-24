type Provider = Readonly<{
  name: string;
  analysisKinds: readonly string[];
  description: string;
  links: readonly Readonly<{ text: string; url: string }>[];
}>;

export type ProviderCatalog = Readonly<{
  integrated: readonly Provider[];
  candidates: readonly Provider[];
}>;

export function renderProviderCatalog(shell: string, catalog: ProviderCatalog): string {
  const groups = ["integrated", "candidates"] as const;
  for (const group of groups) {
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
  return html;
}

function renderProvider(provider: Provider): string {
  const links = provider.links.map(link => {
    const url = new URL(link.url);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error(
        `Cannot render the provider catalog link ${JSON.stringify(link.text)} for ${JSON.stringify(provider.name)}: URL ${JSON.stringify(link.url)} must use HTTP or HTTPS.`
      );
    }
    return `<li><a href="${escapeHtml(link.url)}">${escapeHtml(link.text)}</a></li>`;
  }).join("\n");
  return `<section>
  <h3>${escapeHtml(provider.name)}</h3>
  <p class="provider-analysis-kinds">${escapeHtml(provider.analysisKinds.join(" · "))}</p>
  <p>${escapeHtml(provider.description)}</p>
  <ul class="provider-links">${links}</ul>
</section>`;
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
