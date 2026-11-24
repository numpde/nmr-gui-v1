import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const origin = "http://127.0.0.1:8080";
const apiOrigin = "https://api.example.test:8443";
const destinations = [
  { path: "/v1b", bootstrap: "column-bootstrap", ports: "browser-workspace-ports", view: "Workspace" },
  { path: `/v1b/jobs/job:startup/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:673a626b28779bb1498fa401468d3911b9c5aacce9301261817c916992b2d1a7`,
    bootstrap: "result-viewer-bootstrap", ports: "browser-result-viewer-ports", view: "Result" }
];

for (const browserType of workspaceBrowsers) {
  for (const destination of destinations) {
    for (const outcome of ["ready", "failed"]) {
      test(`${browserType.name()}: ${destination.bootstrap} loads concurrently and ${outcome} replaces loading feedback`, { timeout: 30_000 }, async () => {
        const browser = await browserType.launch();
        const gate = Promise.withResolvers();
        try {
          const page = await browser.newPage();
          await seedRecentlySeenWelcome(page);
          page.setDefaultTimeout(10_000);
          const apiRequests = [];
          page.on("request", request => {
            if (new URL(request.url()).origin === apiOrigin) apiRequests.push(request.url());
          });
          await page.route(`${apiOrigin}/**`, route => route.abort());
          const portsRequested = page.waitForRequest(`${origin}/assets/${destination.ports}-*.js`);
          const bootstrapRequested = page.waitForRequest(`${origin}/assets/${destination.bootstrap}-*.js`);
          await page.route(`${origin}/assets/${destination.ports}-*.js`, async route => {
            await gate.promise;
            if (outcome === "failed") await route.abort("failed");
            else await route.continue();
          });
          await page.goto(`${origin}${destination.path}`, { waitUntil: "domcontentloaded" });
          await portsRequested;
          await bootstrapRequested;
          const loading = page.locator(".startup-status").getByRole("status");
          await loading.waitFor({ state: "visible" });
          assert.equal(await page.getByRole("main", { name: destination.view, exact: true }).count(), 0);
          assert.deepEqual(apiRequests, []);
          gate.resolve();
          const settled = outcome === "ready" ? page.getByRole("main", { name: destination.view, exact: true })
            : page.getByRole("heading", { name: "Workspace unavailable", exact: true });
          await settled.waitFor();
          assert.equal(await loading.count(), 0);
          if (outcome === "failed") assert.deepEqual(apiRequests, []);
        } finally {
          gate.resolve();
          await browser.close();
        }
      });
    }
  }
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: a cold workspace starts using negotiated compressed assets`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      const assets = [];
      page.on("response", response => {
        if (response.url().startsWith(`${origin}/assets/`) && /\.(js|css)$/.test(response.url())) assets.push(response);
      });
      await page.goto(`${origin}/v1b`, { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: "Credentials", exact: true }).waitFor();
      const readyMs = await page.evaluate(() => performance.now());
      await page.waitForLoadState("networkidle");
      assert.ok(assets.length > 0);
      assert.equal(assets.some(asset => new URL(asset.url()).pathname.includes("/upload-zip-")), false,
        "ZIP preparation code must remain unloaded until a file is selected");
      for (const asset of assets) {
        const body = await asset.body();
        if (body.length < 1024) continue;
        assert.equal(asset.headers()["content-encoding"], "gzip", `${new URL(asset.url()).pathname} was not compressed`);
      }
      const bytes = await page.evaluate(() => performance.getEntriesByType("resource")
        .filter(resource => /\/assets\/.*\.(js|css)$/.test(resource.name))
        .reduce((sum, resource) => ({ encoded: sum.encoded + resource.encodedBodySize,
          decoded: sum.decoded + resource.decodedBodySize }), { encoded: 0, decoded: 0 }));
      assert.ok(bytes.encoded > 0 && bytes.encoded < bytes.decoded);
      console.log(`${browserType.name()}: cold local render ${Math.round(readyMs)}ms; asset bytes ${bytes.encoded} encoded / ${bytes.decoded} decoded`);
    } finally { await browser.close(); }
  });
}
