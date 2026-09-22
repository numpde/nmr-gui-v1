import assert from "node:assert/strict";
import test from "node:test";
import { assertForegroundContrast } from "./foreground-contrast.mjs";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

for (const browserType of workspaceBrowsers) {
  for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`${browserType.name()} (${reducedMotion}): member links reveal and briefly highlight the exact directory card`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 480, height: 700 }, reducedMotion });
      const pageErrors = [];
      page.on("pageerror", error => pageErrors.push(error.message));
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        const fixture = await import("/tests/e2e/fixtures/member-navigation.tsx");
        fixture.show();
      });
      for (const dark of [false, true]) {
        await page.evaluate(dark => document.documentElement.classList.toggle("dark-mode", dark), dark);
        for (const link of await page.getByRole("link").all()) await assertForegroundContrast(link, 4.5);
      }
      const requests = [];
      page.on("request", request => requests.push(request.url()));
      for (const noun of ["upload", "provider"]) {
        const summary = page.getByRole("list", { name: `Selected ${noun}s` });
        const links = summary.getByRole("link");
        assert.equal(await links.count(), 4);
        for (const link of await links.all()) {
          assert.equal(await link.innerText(), "");
          assert.equal(await link.getAttribute("title"), `Go to ${noun}`);
          assert.ok((await link.getAttribute("aria-label")).startsWith(`Go to ${noun}: `));
          assert.equal(await link.locator("svg").getAttribute("aria-hidden"), "true");
          const alignment = await link.evaluate(anchor => {
            const row = anchor.parentElement.getBoundingClientRect();
            const label = anchor.previousElementSibling.getBoundingClientRect();
            const icon = anchor.querySelector("svg").getBoundingClientRect();
            const lineHeight = Number.parseFloat(getComputedStyle(anchor.previousElementSibling).lineHeight);
            return {
              trailingOffset: Math.abs(row.right - anchor.getBoundingClientRect().right),
              firstLineOffset: Math.abs(label.top + lineHeight / 2 - icon.top - icon.height / 2)
            };
          });
          assert.ok(alignment.trailingOffset < 1,
            `Navigation icon must occupy the trailing column (${alignment.trailingOffset}px)`);
          assert.ok(alignment.firstLineOffset < 5,
            `Navigation icon must align with the label's first line (${alignment.firstLineOffset}px)`);
        }
        for (const index of [0, 1, 2, 0, 0]) {
          const link = links.nth(index);
          const targetId = decodeURIComponent((await link.getAttribute("href")).slice(1));
          const target = page.locator(`[id="${targetId}"]`);
          await target.evaluate(card => { card.closest(".column-workspace__body").scrollTop = 0; });
          await link.scrollIntoViewIfNeeded();
          if (index === 1) {
            await links.first().focus();
            await page.keyboard.press("Tab");
            assert.equal(await link.evaluate(anchor => document.activeElement === anchor), true);
            assert.equal(await link.evaluate(anchor =>
              getComputedStyle(anchor).outlineStyle
            ), "solid");
            await link.press("Enter");
          } else await link.click();
          assert.equal(await target.evaluate(card => document.activeElement === card), true);
          const visibility = await target.evaluate(card => {
            const rect = card.getBoundingClientRect();
            const body = card.closest(".column-workspace__body").getBoundingClientRect();
            return {
              visible: rect.left >= 0 && rect.right <= innerWidth && rect.top >= body.top && rect.bottom <= body.bottom,
              targeted: card.matches(":target"),
              pageScroll: scrollY
            };
          });
          assert.deepEqual(visibility, { visible: true, targeted: true, pageScroll: 0 });
          const flash = await target.evaluate(card => {
            const style = getComputedStyle(card, "::after");
            return { opacity: Number(style.opacity), pointerEvents: style.pointerEvents, shadow: style.boxShadow };
          });
          assert.ok(flash.opacity > 0);
          assert.equal(flash.pointerEvents, "none");
          assert.notEqual(flash.shadow, "none");
          await page.waitForFunction(id =>
            getComputedStyle(document.getElementById(id), "::after").animationName === "none",
          targetId, { timeout: 3_000 });
          assert.equal(await target.evaluate(card => document.activeElement === card), true);
          assert.deepEqual(await target.evaluate(card => {
            const style = getComputedStyle(card, "::after");
            return {
              active: card.hasAttribute("data-workspace-member-arrival"),
              animationName: style.animationName,
              shadow: style.boxShadow
            };
          }), { active: false, animationName: "none", shadow: "none" });
        }
        if (noun === "provider") {
          const targetId = decodeURIComponent((await links.first().getAttribute("href")).slice(1));
          const target = page.locator(`[id="${targetId}"]`);
          const assertNoArrivalFeedback = async (scenario) => {
            const feedback = await target.evaluate(card => {
              const style = getComputedStyle(card, "::after");
              return {
                active: card.hasAttribute("data-workspace-member-arrival"),
                animationName: style.animationName,
                shadow: style.boxShadow
              };
            });
            assert.deepEqual(feedback,
              { active: false, animationName: "none", shadow: "none" }, scenario);
          };

          await links.first().focus();
          await target.locator(".progressive-text__content").click();
          await assertNoArrivalFeedback("Clicking a Provider offering must not impersonate member navigation");

          await links.first().focus();
          await target.evaluate(card => card.focus());
          await assertNoArrivalFeedback("Programmatic focus must not impersonate member navigation");
        }
        const disclosure = summary.getByRole("button", { name: /^Show more/ });
        await disclosure.scrollIntoViewIfNeeded();
        const hash = await page.evaluate(() => location.hash);
        await disclosure.click();
        assert.equal(await page.evaluate(() => location.hash), hash);
        const previousTarget = page.locator(`[id="${decodeURIComponent(hash.slice(1))}"]`);
        assert.equal(await previousTarget.evaluate(card => card.matches(":target")), true);
        assert.equal(await previousTarget.evaluate(card => getComputedStyle(card).outlineStyle), "none");
        assert.equal(await summary.locator("a button").count(), 0);
      }
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(requests, []);
    } finally { await browser.close(); }
  });
}
}
