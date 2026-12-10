import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
/**
 * Prove that the production entry bundle can report a startup dependency failure.
 *
 * Unit tests cover the startup function itself. This test verifies that the
 * production build keeps that function available when its first dynamically
 * loaded application dependency cannot be fetched.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { chromium } from "playwright";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const ORIGIN = "http://127.0.0.1:8080";
const WORKSPACE_URL = `${ORIGIN}/v1b`;
const CONFIGURED_API_ORIGIN = "https://api.example.test:8443";
const OPERATION_TIMEOUT_MS = 10_000;
const MAX_INDEX_HTML_BYTES = 64 * 1024;

for (const browserType of workspaceBrowsers) {
  for (const target of ["production entry", "development dependency"]) {
    test(`${browserType.name()}: reports a blocked ${target} and reloads after recovery`, { timeout: 30_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage();
        await seedRecentlySeenWelcome(page);
        page.setDefaultTimeout(OPERATION_TIMEOUT_MS);
        const production = target === "production entry";
        const origin = production ? ORIGIN : "http://127.0.0.1:5177";
        const url = production
          ? (await readProductionEntryUrl(page)).href
          : `${origin}/node_modules/vite/dist/client/env.mjs`;
        await page.route(url, route => route.fulfill({ status: 403, contentType: "text/plain", body: "Blocked" }));
        await page.goto(`${origin}/v1b`, { waitUntil: "domcontentloaded" });
        await page.getByRole("heading", { name: "Workspace unavailable", exact: true }).waitFor();
        const message = await page.locator("#root").innerText();
        assert.match(message, /could not load (?:a startup script or one of its dependencies|an application file)/i);
        assert.match(message, /application operator/i);
        assert.doesNotMatch(message, /Loading…/);
        if (production) {
          assert.match(message, /HTTP 403|browser did not provide.*HTTP status/i);
          assert.ok(message.includes(new URL(url).pathname));
        }
        await page.unroute(url);
        await page.getByRole("button", { name: "Reload page", exact: true }).click();
        await page.getByRole("textbox", { name: "Use a credential", exact: true }).waitFor();
        assert.equal(await page.getByRole("heading", { name: "Workspace unavailable", exact: true }).count(), 0);
      } finally { await browser.close(); }
    });
  }
}

test("production startup contains a failed dynamic dependency", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await seedRecentlySeenWelcome(page);
    page.setDefaultTimeout(OPERATION_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(OPERATION_TIMEOUT_MS);
    const entryUrl = await readProductionEntryUrl(page);
    const startupFailure = await installStartupDependencyFailure(
      page,
      entryUrl
    );

    const entryResponsePromise = page.waitForResponse(
      (response) => response.url() === entryUrl.href
    );
    const indexResponse = await page.goto(WORKSPACE_URL, {
      waitUntil: "domcontentloaded"
    });
    const entryResponse = await entryResponsePromise;
    assert.equal(indexResponse?.status(), 200);
    assert.equal(entryResponse.status(), 200);
    await page.getByRole("heading", {
      name: "Workspace unavailable",
      exact: true
    }).waitFor({ state: "visible" });

    const entryIndex = startupFailure.requestPaths.indexOf(entryUrl.pathname);
    assert.equal(startupFailure.entryRequestCount, 1);
    assert.notEqual(entryIndex, -1);
    assert.equal(typeof startupFailure.failedDependencyPath, "string");
    assert.equal(
      startupFailure.requestPaths[entryIndex + 1],
      startupFailure.failedDependencyPath
    );
    assert.equal(await page.title(), "Workspace unavailable");
    assert.equal(await page.getByRole("textbox", {
      name: "Use a credential",
      exact: true
    }).count(), 0);

    const alertText = await page.getByRole("alert").textContent();
    assert.match(alertText ?? "", /workspace was not opened/i);
    const pageText = await page.locator("body").innerText();
    assert.match(pageText, /could not load an application file/i);
    assert.match(pageText, /check your internet connection/i);
    assert.match(pageText, /connection change or an application update can interrupt loading/i);
    assert.match(pageText, /contact the application operator/i);
    assert.doesNotMatch(pageText, /API contract job-execution-attempt-list/);
    assert.doesNotMatch(
      pageText,
      new RegExp(escapeRegExp(startupFailure.failedDependencyPath))
    );
    assert.doesNotMatch(
      pageText,
      new RegExp(escapeRegExp(CONFIGURED_API_ORIGIN))
    );
    await page.getByRole("button", { name: "Reload page", exact: true }).click();
    await page.getByRole("textbox", { name: "Use a credential", exact: true })
      .waitFor({ state: "visible" });
    assert.equal(await page.getByRole("heading", {
      name: "Workspace unavailable", exact: true
    }).count(), 0);
  } finally {
    await browser.close();
  }
});

/**
 * Read the generated entry URL from bounded production HTML.
 *
 * The generated asset name is intentionally not a checked-in test input.
 * Browser parsing preserves HTML semantics without duplicating Vite's naming.
 */
async function readProductionEntryUrl(page) {
  const response = await fetch(WORKSPACE_URL, {
    signal: AbortSignal.timeout(OPERATION_TIMEOUT_MS)
  });
  assert.equal(response.status, 200);
  const contentLength = response.headers.get("content-length");
  if (contentLength !== null) {
    assert.ok(Number(contentLength) <= MAX_INDEX_HTML_BYTES);
  }
  const index = await response.text();
  assert.ok(Buffer.byteLength(index, "utf8") <= MAX_INDEX_HTML_BYTES);
  const moduleSources = await page.evaluate((html) => {
    const document = new DOMParser().parseFromString(html, "text/html");
    return [...document.querySelectorAll('script[type="module"][src]')]
      .map((script) => script.getAttribute("src"));
  }, index);
  assert.equal(moduleSources.length, 1);
  const entryUrl = new URL(moduleSources[0], WORKSPACE_URL);
  assert.equal(entryUrl.origin, ORIGIN);
  assert.match(entryUrl.pathname, /^\/assets\/[^/]+\.js$/);
  return entryUrl;
}

/**
 * Allow the entry module, then fail exactly its first JavaScript dependency.
 *
 * The entry module owns the fallback for asynchronous application imports;
 * the classic-script guard separately contains failures of the entry itself.
 */
async function installStartupDependencyFailure(page, entryUrl) {
  const observation = {
    requestPaths: [],
    entryRequestCount: 0,
    failedDependencyPath: undefined
  };

  await page.route(`${ORIGIN}/assets/*.js`, async (route) => {
    const path = new URL(route.request().url()).pathname;
    observation.requestPaths.push(path);
    if (path === entryUrl.pathname) {
      observation.entryRequestCount += 1;
      await route.continue();
      return;
    }
    if (
      observation.entryRequestCount > 0 &&
      observation.failedDependencyPath === undefined
    ) {
      observation.failedDependencyPath = path;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  return observation;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
