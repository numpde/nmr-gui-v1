import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { responseForAction } from "./response-for-action.mjs";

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
