import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
/**
 * Probe SVG style enforcement in real browsers behind the production web image.
 *
 * This test distinguishes construction-time CSP behavior from behavior after
 * DOM attachment. It does not assess molecule depiction or visual accuracy.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { chromium, firefox, webkit } from "playwright";

const SVG_NS = "http://www.w3.org/2000/svg";

async function styleViolations(page) {
  return page.evaluate(() => globalThis.__cspViolations.filter(
    (event) => event.effectiveDirective.startsWith("style-src")
  ));
}

async function flushCspEvents(page) {
  const before = await page.evaluate(() => globalThis.__cspViolations.length);
  // CSP queues violation events after the JavaScript task that caused them.
  // Waiting for this later, deliberately blocked script drains violations from
  // the preceding mutations; confirming non-execution also proves enforcement.
  await page.evaluate(() => {
    const sentinel = document.createElement("script");
    sentinel.textContent = "globalThis.__cspSentinelRan = true";
    document.body.append(sentinel);
  });
  await page.waitForFunction((count) => globalThis.__cspViolations.length > count, before);
  assert.equal(await page.evaluate(() => globalThis.__cspSentinelRan), undefined);
}

async function resetViolations(page) {
  await page.evaluate(() => { globalThis.__cspViolations.length = 0; });
}

for (const [name, browserType] of Object.entries({ chromium, firefox, webkit })) {
  test(name, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      await page.addInitScript(() => {
        globalThis.__cspViolations = [];
        document.addEventListener("securitypolicyviolation", (event) => {
          globalThis.__cspViolations.push({
            disposition: event.disposition,
            effectiveDirective: event.effectiveDirective
          });
        });
      });
      const response = await page.goto("http://127.0.0.1:8080/v1b");
      assert.equal(response?.status(), 200);
      await page.getByRole("textbox", {
        name: "Use a credential",
        exact: true
      }).waitFor({ state: "visible" });
      const policy = response.headers()["content-security-policy"];
      assert.equal(typeof policy, "string");
      assert.doesNotMatch(
        policy,
        /(?:^|;)\s*style-src(?:-|\s|$)/
      );
      await flushCspEvents(page);
      assert.deepEqual(await styleViolations(page), []);

      // This positive control proves that violation capture is active and that
      // blocked CSS cannot override native SVG presentation attributes.
      await resetViolations(page);
      await page.evaluate((namespace) => {
        const svg = document.createElementNS(namespace, "svg");
        const style = document.createElementNS(namespace, "style");
        style.textContent = ".probe { fill: red !important; }";
        const circle = document.createElementNS(namespace, "circle");
        circle.setAttribute("class", "probe");
        circle.setAttribute("fill", "green");
        circle.setAttribute("style", "stroke: red !important");
        circle.setAttribute("stroke", "green");
        svg.append(style, circle);
        document.body.append(svg);
        globalThis.__attachedProbe = circle;
      }, SVG_NS);
      await page.waitForFunction(() => globalThis.__cspViolations.some(
        (event) => event.effectiveDirective.startsWith("style-src")
      ));
      const attachedViolations = await styleViolations(page);
      for (const directive of ["style-src-elem", "style-src-attr"]) {
        assert.ok(attachedViolations.some((event) =>
          event.disposition === "enforce" &&
          event.effectiveDirective === directive
        ));
      }
      assert.equal(
        await page.evaluate(() => getComputedStyle(globalThis.__attachedProbe).fill),
        "rgb(0, 128, 0)"
      );
      assert.equal(
        await page.evaluate(() => getComputedStyle(globalThis.__attachedProbe).stroke),
        "rgb(0, 128, 0)"
      );

      // Native presentation attributes are the CSP-compatible output that the
      // build-patched renderer must emit.
      await resetViolations(page);
      await page.evaluate((namespace) => {
        const svg = document.createElementNS(namespace, "svg");
        const circle = document.createElementNS(namespace, "circle");
        circle.setAttribute("fill", "green");
        circle.setAttribute("stroke", "green");
        svg.append(circle);
        document.body.append(svg);
        globalThis.__nativeProbe = circle;
      }, SVG_NS);
      await flushCspEvents(page);
      assert.deepEqual(await styleViolations(page), []);
      assert.equal(
        await page.evaluate(() => getComputedStyle(globalThis.__nativeProbe).fill),
        "rgb(0, 128, 0)"
      );

      // Keep this SVG detached: the result decides whether output cleanup can
      // occur before attachment or style creation must be prevented upstream.
      await resetViolations(page);
      await page.evaluate((namespace) => {
        const svg = document.createElementNS(namespace, "svg");
        const style = document.createElementNS(namespace, "style");
        style.textContent = ".probe { fill: red; }";
        const circle = document.createElementNS(namespace, "circle");
        circle.setAttribute("style", "stroke: red");
        svg.append(style, circle);
      }, SVG_NS);
      await flushCspEvents(page);
      const detachedViolations = await styleViolations(page);
      // The style attribute was assigned while detached. Requiring an enforcing
      // attribute violation here proves that post-render cleanup is too late.
      assert.ok(detachedViolations.some((event) =>
        event.disposition === "enforce" &&
        event.effectiveDirective === "style-src-attr"
      ));
      assert.equal(detachedViolations.some(
        (event) => event.effectiveDirective === "style-src-elem"
      ), false);
    } finally {
      await browser.close();
    }
  });
}
