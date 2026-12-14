import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { responseForAction } from "./response-for-action.mjs";
import { replaceSuccessResponse } from "./response-loss.mjs";

test("Chromium decodes mutation receipts within the response-loss scope and preserves decoding failures", { timeout: 15_000 }, async (t) => {
  let mutations = 0;
  const server = createServer((request, response) => {
    if (request.url === "/") {
      response.setHeader("content-type", "text/html");
      response.end(`<!doctype html><button onclick="fetch('/write', { method: 'POST' }).then(response => response.json()).then(() => fetch('/read')).catch(() => {})">Submit</button>`);
    } else {
      response.setHeader("content-type", "application/json");
      if (request.url === "/write" && ++mutations === 2) response.end("invalid JSON");
      else response.end(JSON.stringify({ reference: "receipt-1" }));
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      server.closeAllConnections();
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  });
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(origin);
  const receipt = await replaceSuccessResponse(page, `${origin}/read`, "GET", 200, async () => {
    const response = await responseForAction(page,
      request => request.method() === "POST" && request.url() === `${origin}/write`,
      () => page.getByRole("button", { name: "Submit" }).click(), 5000);
    assert.equal(response.status(), 200);
    return response.json();
  });
  assert.deepEqual(receipt, { reference: "receipt-1" });
  await assert.rejects(replaceSuccessResponse(page, `${origin}/read`, "GET", 200, async () => {
    const response = await responseForAction(page,
      request => request.method() === "POST" && request.url() === `${origin}/write`,
      () => page.getByRole("button", { name: "Submit" }).click(), 5000);
    return response.json();
  }), SyntaxError);
  assert.equal(mutations, 2, "A failed decode must not repeat the mutation.");
});

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: action response ignores an earlier matching request`, { timeout: 15_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      const origin = "https://capture.example.test";
      const url = `${origin}/read`;
      const earlierRequest = Promise.withResolvers();
      const releaseEarlier = Promise.withResolvers();
      let reads = 0;
      await page.route(`${origin}/**`, async route => {
        if (route.request().url() !== url) {
          await route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
          return;
        }
        const read = ++reads;
        if (read === 1) {
          earlierRequest.resolve();
          await releaseEarlier.promise;
        }
        await route.fulfill({ json: { read } });
      });
      await page.goto(origin);
      await page.evaluate(url => { void fetch(url); }, url);
      await earlierRequest.promise;
      const response = await responseForAction(page, request => request.url() === url, async () => {
        const earlierResponse = page.waitForResponse(url);
        releaseEarlier.resolve();
        await earlierResponse;
        await page.evaluate(url => fetch(url).then(response => response.json()), url);
      }, 5000);
      assert.deepEqual(await response.json(), { read: 2 });
      assert.equal(reads, 2);
    } finally {
      await browser.close();
    }
  });

  test(`${browserType.name()}: action response does not hide a failed request`, { timeout: 15_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      const url = "https://capture.example.test/read";
      await page.route("https://capture.example.test/**", async route => {
        if (route.request().url() === url) await route.abort();
        else await route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
      });
      await page.goto("https://capture.example.test");
      await assert.rejects(responseForAction(page, request => request.url() === url,
        () => page.evaluate(url => fetch(url).catch(() => {}), url), 5000), /did not receive a response/);
    } finally {
      await browser.close();
    }
  });
}
