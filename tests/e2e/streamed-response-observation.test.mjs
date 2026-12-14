import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

// API replies are no-store and read as streams. Gate the remainder until a read
// is pending so inspector completion cannot rely on a fully buffered reply.
for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: inspector observes completed streamed responses`, { timeout: 20_000 }, async t => {
    let releaseRemainder;
    const server = createServer((request, response) => {
      const url = new URL(request.url, "http://localhost");
      if (url.pathname !== "/data") return response.end("<!doctype html>");
      response.writeHead(200, {
        "content-type": "application/json",
        "cache-control": url.searchParams.get("cache"),
        "content-length": "11"
      });
      if (url.searchParams.get("split") === "true") {
        response.write('{"ok":');
        releaseRemainder = () => { response.end("true}"); };
      } else {
        releaseRemainder = () => {};
        response.end('{"ok":true}');
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    let browser;
    t.after(async () => {
      try { await browser?.close(); }
      finally {
        server.closeAllConnections();
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      }
    });
    browser = await browserType.launch();
    console.log(JSON.stringify({ engine: browserType.name(), browser: browser.version(),
      playwright: createRequire(import.meta.url)("playwright/package.json").version }));
    const origin = `http://127.0.0.1:${server.address().port}`;
    for (const [cache, reader, split] of [["no-store", "stream", true], ["no-store", "json", true],
      ["no-cache", "stream", true], ["no-store", "stream", false]]) {
      await t.test(`${cache}, ${reader}, ${split ? "split" : "buffered"}`, { timeout: 5_000 }, async c => {
        const context = await browser.newContext();
        c.after(() => context.close());
        const page = await context.newPage();
        await page.exposeFunction("releaseRemainder", () => releaseRemainder());
        await page.goto(origin);
        const url = `${origin}/data?cache=${cache}&split=${split}`;
        const terminal = Promise.withResolvers();
        page.on("requestfinished", request => {
          if (request.url() === url) terminal.resolve("finished");
        });
        page.on("requestfailed", request => {
          if (request.url() === url) terminal.resolve(request.failure().errorText);
        });
        const headers = page.waitForResponse(url);
        const received = await page.evaluate(async ({ url, reader }) => {
          const response = await fetch(url, { cache: "no-store" });
          if (reader === "json") {
            const reading = response.json();
            await window.releaseRemainder();
            return reading;
          }
          const stream = response.body.getReader();
          const chunks = [];
          const first = await stream.read();
          chunks.push(...first.value);
          let pending = stream.read();
          await window.releaseRemainder();
          while (true) {
            const chunk = await pending;
            if (chunk.done) break;
            chunks.push(...chunk.value);
            pending = stream.read();
          }
          stream.releaseLock();
          return JSON.parse(new TextDecoder().decode(new Uint8Array(chunks)));
        }, { url, reader });
        assert.deepEqual(received, { ok: true });
        const outcome = await terminal.promise;
        const response = await headers;
        let body;
        let bodyError;
        try { body = await response.json(); }
        catch (error) { bodyError = error.message; }
        console.log(JSON.stringify({ cache, reader, split, pageBody: received, status: response.status(), outcome, body, bodyError }));
        assert.equal(outcome, "finished");
        assert.equal(bodyError, undefined);
        assert.deepEqual(body, received);
      });
    }
  });
}
