// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderProviderCatalog, type ProviderCatalog } from "../../../src/features/providers/render";

const integrated = "<!-- provider-catalog:integrated -->";
const candidates = "<!-- provider-catalog:candidates -->";
const updatedAt = "<!-- provider-catalog:updated-at -->";
const shell = `<main><div id="integrated">${integrated}</div><div id="candidates">${candidates}</div><p class="provider-updated">Last updated: ${updatedAt}</p></main>`;
const catalog: ProviderCatalog = {
  updatedAt: "2024-01-02T03:04:05Z",
  integrated: [{
    name: 'Provider <img src=x onerror="alert(1)"> & partners',
    analysisKinds: ["¹H <structure>", "¹³C & shifts"],
    description: "Text </p><script>alert('x')</script> $& $` $'",
    authors: 'Author <svg onload="alert(1)"> & colleagues',
    year: '2026 "<',
    publications: [{ text: "Journal <script> & preprint", url: 'https://example.test/paper?title="quoted"&id=1' }],
    links: [{ text: 'Source <svg onload="alert(1)">', url: 'https://example.test/?q="quoted"&value=\'single\'' }]
  }],
  candidates: [{ name: "Future provider", analysisKinds: [], description: "Candidate only", links: [], authors: null, year: "2026", publications: [] }]
};

describe("provider catalog HTML", () => {
  it("preserves catalog text and links without interpreting markup or replacement patterns", () => {
    const html = renderProviderCatalog(shell, catalog);
    const document = new DOMParser().parseFromString(html, "text/html");
    expect(document.querySelector("#integrated h3")?.textContent).toBe(catalog.integrated[0]!.name);
    expect(document.querySelector("#integrated .provider-analysis-kinds")?.textContent).toBe("¹H <structure> · ¹³C & shifts");
    expect(document.querySelector("#integrated section > p:not([class])")?.textContent).toBe(catalog.integrated[0]!.description);
    expect(document.querySelector(".provider-links a")?.textContent).toBe(catalog.integrated[0]!.links[0]!.text);
    expect(document.querySelector(".provider-links a")?.getAttribute("href")).toBe(catalog.integrated[0]!.links[0]!.url);
    expect(document.querySelector(".provider-publications")?.textContent)
      .toBe(`${catalog.integrated[0]!.authors} (${catalog.integrated[0]!.year}). ${catalog.integrated[0]!.publications[0]!.text}.`);
    expect(document.querySelector(".provider-publications a")?.getAttribute("href"))
      .toBe(catalog.integrated[0]!.publications[0]!.url);
    expect(document.querySelector("#candidates .provider-publications")).toBeNull();
    expect(document.querySelector("script, img, svg, [onerror], [onload]")).toBeNull();
    expect(document.querySelector("#candidates h3")?.textContent).toBe("Future provider");
    expect(html).not.toContain("<!-- provider-catalog:");
  });

  it("keeps the content-update time unchanged when rendered later", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
      const initial = renderProviderCatalog(shell, catalog);
      vi.setSystemTime(new Date("2040-01-01T00:00:00Z"));
      expect(renderProviderCatalog(shell, catalog)).toBe(initial);
      const time = new DOMParser().parseFromString(initial, "text/html").querySelector("time");
      expect(time?.getAttribute("datetime")).toBe(catalog.updatedAt);
      expect(time?.textContent).toBe("2024-01-02 03:04:05 UTC");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows an aging relative label alongside the unchanged exact timestamp", async () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    try {
      vi.setSystemTime(new Date("2024-01-02T03:09:05Z"));
      document.body.innerHTML = renderProviderCatalog(shell, catalog);
      await import("../../../src/features/providers/provider-catalog");
      const time = document.querySelector("time")!;
      const relative = document.querySelector(".provider-updated-relative")!;
      expect(time.textContent).toBe("2024-01-02 03:04:05 UTC");
      expect(relative.textContent).toBe("(5 minutes ago)");
      vi.advanceTimersByTime(60_000);
      expect(relative.textContent).toBe("(6 minutes ago)");
      expect(time.textContent).toBe("2024-01-02 03:04:05 UTC");
      expect(time.dateTime).toBe(catalog.updatedAt);
    } finally {
      visibility.mockRestore();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it.each([integrated, candidates, updatedAt])("rejects missing or duplicated insertion points: %s", marker => {
    for (const [html, count] of [[shell.replace(marker, ""), 0], [shell + marker, 2]] as const) {
      expect(() => renderProviderCatalog(html, catalog)).toThrow(`contains ${count} copies of ${marker}`);
    }
  });

  it.each(["links", "publications"] as const)("rejects executable link schemes in %s", field => {
    const provider = { ...catalog.integrated[0]!, [field]: [{ text: "Unsafe source", url: "javascript:alert(1)" }] };
    expect(() => renderProviderCatalog(shell, { ...catalog, integrated: [provider], candidates: [] }))
      .toThrow(/Unsafe source.*HTTP or HTTPS/);
  });
});
