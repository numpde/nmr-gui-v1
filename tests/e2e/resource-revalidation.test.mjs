import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const api = "https://api.example.test:8443";
const project = "project:revalidation";
const oldCursor = Buffer.from("old-page-two").toString("base64url");
const freshCursor = Buffer.from("fresh-page-two").toString("base64url");
const uploads = Array.from({ length: 4 }, (_, index) => ({
  upload_ref: `upload:sha256:${String(index + 1).repeat(64)}`, project_ref: project,
  creator_ref: "principal:user:revalidation", byte_length: 3, created_at: "2026-09-09T00:00:00Z",
  content_hash: null, finalized_at: null,
  description: `Upload ${index + 1}: ${"A descriptive heading with enough text to expand. ".repeat(12)}`
}));

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: unchanged revalidation preserves loaded cards, disclosures and description drafts`, { timeout: 40_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1500, height: 850 } });
      await seedRecentlySeenWelcome(page);
      page.setDefaultTimeout(8000);
      let revalidating = false;
      const firstPage = Promise.withResolvers();
      const secondPage = Promise.withResolvers();
      let pageTwoRequested = false;
      await page.route(`${api}/**`, async route => {
        const url = new URL(route.request().url());
        let body;
        if (url.pathname === "/v1/projects") {
          body = { schema_id: "nmr.project.list.response.v1", projects: [
            { project_ref: project, description: "Revalidation" },
            { project_ref: "project:other", description: "Other" }
          ], next_cursor: null };
        } else if (url.pathname === "/v1/uploads") {
          const continuation = url.searchParams.has("cursor");
          if (revalidating) {
            if (continuation) { pageTwoRequested = true; await secondPage.promise; }
            else await firstPage.promise;
          }
          body = { schema_id: "nmr.upload.list.response.v1", project_ref: project,
            uploads: continuation ? uploads.slice(2) : uploads.slice(0, 2),
            next_cursor: continuation ? null : revalidating ? freshCursor : oldCursor };
        } else if (url.pathname.startsWith("/v1/uploads/")) {
          body = { schema_id: "nmr.upload.metadata.response.v1", ...uploads[0] };
        } else { await route.abort(); return; }
        await route.fulfill({ status: 200, contentType: "application/json", headers: {
          "Cache-Control": "no-store", "Nmr-Api-Topology": "web",
          "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Nmr-Api-Topology"
        }, body: JSON.stringify(body) });
      });
      await page.goto("http://127.0.0.1:8080/v1b", { waitUntil: "networkidle" });
      const { privateKey, publicKey } = generateKeyPairSync("ed25519");
      await page.getByRole("textbox", { name: "Use a credential", exact: true }).fill(JSON.stringify({
        schema_id: "nmr.user.private_signing_credential.v2", algorithm: "ed25519",
        principal_ref: "principal:user:revalidation", credential_ref: `credential:user:key:v1:${"2".repeat(64)}`,
        public_key_spki_der_b64: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
        private_key_pkcs8_pem: privateKey.export({ type: "pkcs8", format: "pem" })
      }));
      await page.getByRole("button", { name: "Import", exact: true }).click();
      await page.getByRole("button", { name: "Refresh projects", exact: true }).click();
      await page.getByRole("button", { name: `Select Project ${project}`, exact: true }).press("Enter");
      const refresh = page.getByRole("button", { name: "Refresh uploads", exact: true });
      await refresh.click();
      await page.getByRole("button", { name: "Load more uploads", exact: true }).click();
      const column = page.locator('[data-workspace-column="uploads"]');
      await page.waitForFunction(() => document.querySelectorAll('[data-workspace-column="uploads"] article').length === 4);
      const cards = await column.locator("article").elementHandles();
      const disclosure = column.getByRole("button", { name: `Show more of Upload description for ${uploads[0].upload_ref}`, exact: true });
      await disclosure.click();
      await page.getByRole("button", { name: `Show Upload ${uploads[0].upload_ref}`, exact: true }).press("Enter");
      const draft = page.getByRole("textbox", { name: "Upload description", exact: true });
      await draft.fill("Keep this unsaved description");
      const draftNode = await draft.elementHandle();
      revalidating = true;
      await refresh.focus(); await refresh.press("Shift+Enter");
      await page.waitForFunction(() => document.querySelector('[aria-label="Refresh uploads"]').getAttribute("aria-busy") === "true");
      for (const card of cards) assert.equal(await card.evaluate(node => node.isConnected), true, "Accepted cards stay mounted during revalidation");
      firstPage.resolve();
      await assertEventually(() => pageTwoRequested, "The previously loaded second page must be revalidated");
      assert.equal(await column.locator("article").count(), 4, "Page one must not replace the loaded window");
      for (const card of cards) assert.equal(await card.evaluate(node => node.isConnected), true);
      secondPage.resolve();
      await page.waitForFunction(() => document.querySelector('[aria-label="Refresh uploads"]').getAttribute("aria-busy") === "false");
      assert.equal(await refresh.getAttribute("aria-pressed"), "true", "Equal accepted content keeps watching");
      for (const card of cards) assert.equal(await card.evaluate(node => node.isConnected), true, "Equal responses keep the same card nodes");
      assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
      assert.equal(await draft.inputValue(), "Keep this unsaved description");
      assert.equal(await draftNode.evaluate(node => node.isConnected), true, "The description editor stays mounted");
      await refresh.click();
    } finally { await browser.close(); }
  });
}
async function assertEventually(condition, message) {
  const deadline = Date.now() + 8000;
  while (!condition()) {
    if (Date.now() > deadline) assert.fail(message);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}
