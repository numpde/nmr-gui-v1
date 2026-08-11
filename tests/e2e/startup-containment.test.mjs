import assert from "node:assert/strict";
import test from "node:test";

import { chromium } from "playwright";

const ORIGIN = "http://127.0.0.1:8080";
const INDEX_URL = `${ORIGIN}/index.html`;
const API_ORIGIN = "https://api.example.test:8443";
const OPERATION_TIMEOUT_MS = 10_000;
const MAX_INDEX_BYTES = 64 * 1024;

test("production startup contains a failed dynamic dependency", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(OPERATION_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(OPERATION_TIMEOUT_MS);
    const entryUrl = await productionEntryUrl(page);
    const assetRequests = [];
    let entryRequested = false;
    let abortedPath;

    await page.route(`${ORIGIN}/assets/*.js`, async (route) => {
      const path = new URL(route.request().url()).pathname;
      assetRequests.push(path);
      if (path === entryUrl.pathname) {
        entryRequested = true;
        await route.continue();
        return;
      }
      if (entryRequested && abortedPath === undefined) {
        abortedPath = path;
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    const entryResponsePromise = page.waitForResponse(
      (response) => response.url() === entryUrl.href
    );
    const indexResponse = await page.goto(INDEX_URL, {
      waitUntil: "domcontentloaded"
    });
    const entryResponse = await entryResponsePromise;
    assert.equal(indexResponse?.status(), 200);
    assert.equal(entryResponse.status(), 200);
    await page.getByRole("heading", {
      name: "Molecular debugger unavailable",
      exact: true
    }).waitFor({ state: "visible" });

    const entryIndex = assetRequests.indexOf(entryUrl.pathname);
    assert.equal(
      assetRequests.filter((path) => path === entryUrl.pathname).length,
      1
    );
    assert.notEqual(entryIndex, -1);
    assert.equal(typeof abortedPath, "string");
    assert.equal(assetRequests[entryIndex + 1], abortedPath);
    assert.equal(await page.title(), "Molecular debugger unavailable");
    assert.equal(await page.getByRole("heading", {
      name: "Molecular debugger",
      exact: true
    }).count(), 0);

    const alertText = await page.getByRole("alert").textContent();
    assert.match(alertText ?? "", /workspace was not opened/i);
    const pageText = await page.locator("body").innerText();
    assert.match(pageText, /reload the page/i);
    assert.match(pageText, /contact the application operator/i);
    assert.doesNotMatch(pageText, /API contract job-execution-attempt-list/);
    assert.doesNotMatch(pageText, new RegExp(escapeRegExp(abortedPath)));
    assert.doesNotMatch(pageText, new RegExp(escapeRegExp(API_ORIGIN)));
  } finally {
    await browser.close();
  }
});

async function productionEntryUrl(page) {
  const response = await fetch(INDEX_URL, {
    signal: AbortSignal.timeout(OPERATION_TIMEOUT_MS)
  });
  assert.equal(response.status, 200);
  const contentLength = response.headers.get("content-length");
  if (contentLength !== null) {
    assert.ok(Number(contentLength) <= MAX_INDEX_BYTES);
  }
  const index = await response.text();
  assert.ok(Buffer.byteLength(index, "utf8") <= MAX_INDEX_BYTES);
  const moduleSources = await page.evaluate((html) => {
    const document = new DOMParser().parseFromString(html, "text/html");
    return [...document.querySelectorAll('script[type="module"][src]')]
      .map((script) => script.getAttribute("src"));
  }, index);
  assert.equal(moduleSources.length, 1);
  const entryUrl = new URL(moduleSources[0], INDEX_URL);
  assert.equal(entryUrl.origin, ORIGIN);
  assert.match(entryUrl.pathname, /^\/assets\/[^/]+\.js$/);
  return entryUrl;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
