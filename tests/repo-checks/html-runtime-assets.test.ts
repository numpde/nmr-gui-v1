// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const origin = "https://gui.example.test";

function remoteAssetRequests(html: string): string[] {
  const document = new DOMParser().parseFromString(html, "text/html");
  const assets = document.querySelectorAll('script[src],link[rel~="stylesheet"][href],link[rel~="modulepreload"][href],link[rel~="preload"][href],link[rel~="icon"][href]');
  return [...assets].map(asset => asset.getAttribute(asset.tagName === "SCRIPT" ? "src" : "href")!)
    .filter(url => {
      const request = new URL(url, origin);
      return request.origin !== origin && request.protocol !== "data:";
    });
}

describe("HTML runtime assets", () => {
  it("distinguishes remote asset requests from metadata and navigation URLs", () => {
    expect(remoteAssetRequests('<html itemtype="https://schema.example.test/WebSite"><head><link rel="canonical" href="https://site.example.test/"><link rel="icon" href="data:image/svg+xml,icon"><script src="/src/theme.js"></script><link rel="alternate stylesheet" href="//assets.example.test/style.css"></head><body><a href="https://help.example.test/">Help</a></body></html>'))
      .toEqual(["//assets.example.test/style.css"]);
  });

  it("keeps loaded assets local in every application document", () => {
    for (const file of readdirSync("/repo/app").filter(file => file.endsWith(".html"))) {
      expect(remoteAssetRequests(readFileSync(`/repo/app/${file}`, "utf8")), file).toEqual([]);
    }
  });
});
