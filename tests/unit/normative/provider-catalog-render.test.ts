// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderProviderCatalog, type ProviderCatalog } from "../../../src/features/providers/render";

const integrated = "<!-- provider-catalog:integrated -->";
const candidates = "<!-- provider-catalog:candidates -->";
const shell = `<main><div id="integrated">${integrated}</div><div id="candidates">${candidates}</div></main>`;
const catalog: ProviderCatalog = {
  integrated: [{
    name: 'Provider <img src=x onerror="alert(1)"> & partners',
    analysisKinds: ["¹H <structure>", "¹³C & shifts"],
    description: "Text </p><script>alert('x')</script> $& $` $'",
    links: [{ text: 'Source <svg onload="alert(1)">', url: 'https://example.test/?q="quoted"&value=\'single\'' }]
  }],
  candidates: [{ name: "Future provider", analysisKinds: [], description: "Candidate only", links: [] }]
};

describe("provider catalog HTML", () => {
  it("preserves catalog text and links without interpreting markup or replacement patterns", () => {
    const html = renderProviderCatalog(shell, catalog);
    const document = new DOMParser().parseFromString(html, "text/html");
    expect(document.querySelector("#integrated h3")?.textContent).toBe(catalog.integrated[0]!.name);
    expect(document.querySelector("#integrated .provider-analysis-kinds")?.textContent).toBe("¹H <structure> · ¹³C & shifts");
    expect(document.querySelector("#integrated section > p:not([class])")?.textContent).toBe(catalog.integrated[0]!.description);
    expect(document.querySelector("a")?.textContent).toBe(catalog.integrated[0]!.links[0]!.text);
    expect(document.querySelector("a")?.getAttribute("href")).toBe(catalog.integrated[0]!.links[0]!.url);
    expect(document.querySelector("script, img, svg, [onerror], [onload]")).toBeNull();
    expect(document.querySelector("#candidates h3")?.textContent).toBe("Future provider");
    expect(html).not.toContain("<!-- provider-catalog:");
  });

  it.each([integrated, candidates])("rejects missing or duplicated insertion points: %s", marker => {
    for (const [html, count] of [[shell.replace(marker, ""), 0], [shell + marker, 2]] as const) {
      expect(() => renderProviderCatalog(html, catalog)).toThrow(`contains ${count} copies of ${marker}`);
    }
  });

  it("rejects executable link schemes even when HTML attributes would be escaped", () => {
    const provider = { ...catalog.integrated[0]!, links: [{ text: "Unsafe source", url: "javascript:alert(1)" }] };
    expect(() => renderProviderCatalog(shell, { integrated: [provider], candidates: [] }))
      .toThrow(/Unsafe source.*HTTP or HTTPS/);
  });
});
