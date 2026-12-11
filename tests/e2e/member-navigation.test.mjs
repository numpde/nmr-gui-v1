import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { assertForegroundContrast } from "./foreground-contrast.mjs";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const TRANSPARENT = "rgba(0, 0, 0, 0)";

function buttonPresentation(button) {
  return button.evaluate(control => {
    const style = getComputedStyle(control);
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      boxShadow: style.boxShadow,
      transform: style.transform
    };
  });
}

for (const browserType of workspaceBrowsers) {
  for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`${browserType.name()} (${reducedMotion}): member navigation reveals and briefly highlights the exact directory card`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 480, height: 700 }, reducedMotion });
      await seedRecentlySeenWelcome(page);
      const pageErrors = [];
      page.on("pageerror", error => pageErrors.push(error.message));
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle" });
      await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
      await page.evaluate(async () => {
        const fixture = await import("/tests/e2e/fixtures/member-navigation.tsx");
        fixture.show();
      });
      for (const dark of [false, true]) {
        await page.evaluate(dark => document.documentElement.classList.toggle("dark-mode", dark), dark);
        for (const button of await page.getByRole("button", { name: /^Go to/ }).all()) {
          await assertForegroundContrast(button, 4.5);
          assert.deepEqual(await buttonPresentation(button), {
            backgroundColor: TRANSPARENT,
            borderColor: TRANSPARENT,
            boxShadow: "none",
            transform: "none"
          });
        }
      }
      const initialUrl = page.url();
      const memberReferences = ["first", "second", "unloaded", "long"];
      const requests = [];
      page.on("request", request => requests.push(request.url()));
      for (const noun of ["upload", "provider"]) {
        const summary = page.getByRole("list", { name: `Selected ${noun}s` });
        const buttons = summary.getByRole("button", { name: new RegExp(`^Go to ${noun}:`) });
        assert.equal(await buttons.count(), 4);
        const firstButton = buttons.first();
        await firstButton.hover();
        const hoverPresentation = await buttonPresentation(firstButton);
        assert.notEqual(hoverPresentation.backgroundColor, TRANSPARENT);
        assert.notEqual(hoverPresentation.borderColor, TRANSPARENT);
        assert.notEqual(hoverPresentation.boxShadow, "none");
        await page.mouse.down();
        const pressedPresentation = await buttonPresentation(firstButton);
        assert.notEqual(pressedPresentation.borderColor, TRANSPARENT);
        assert.notEqual(pressedPresentation.boxShadow, "none");
        assert.notEqual(pressedPresentation.transform, "none");
        await page.mouse.move(0, 0);
        await page.mouse.up();
        for (const button of await buttons.all()) {
          assert.equal(await button.innerText(), "");
          assert.equal(await button.getAttribute("title"), `Go to ${noun}`);
          assert.ok((await button.getAttribute("aria-label")).startsWith(`Go to ${noun}: `));
          assert.equal(await button.locator("span").getAttribute("aria-hidden"), "true");
          const alignment = await button.evaluate(control => {
            const row = control.parentElement.getBoundingClientRect();
            const label = control.previousElementSibling.getBoundingClientRect();
            const icon = control.querySelector("svg").getBoundingClientRect();
            const lineHeight = Number.parseFloat(getComputedStyle(control.previousElementSibling).lineHeight);
            return {
              trailingOffset: Math.abs(row.right - control.getBoundingClientRect().right),
              firstLineOffset: Math.abs(label.top + lineHeight / 2 - icon.top - icon.height / 2)
            };
          });
          assert.ok(alignment.trailingOffset < 1,
            `Navigation icon must occupy the trailing column (${alignment.trailingOffset}px)`);
          assert.ok(alignment.firstLineOffset < 5,
            `Navigation icon must align with the label's first line (${alignment.firstLineOffset}px)`);
        }
        for (const index of [0, 1, 2, 0, 0]) {
          const button = buttons.nth(index);
          const targetId = `workspace-${noun}-${memberReferences[index]}`;
          const target = page.locator(`[id="${targetId}"]`);
          await target.evaluate(card => { card.closest(".column-workspace__body").scrollTop = 0; });
          await button.scrollIntoViewIfNeeded();
          if (index === 1) {
            await buttons.first().focus();
            await page.keyboard.press("Tab");
            assert.equal(await button.evaluate(control => document.activeElement === control), true);
            assert.equal(await button.evaluate(control =>
              getComputedStyle(control).outlineStyle
            ), "solid");
            await button.press("Enter");
          } else await button.click();
          assert.equal(await target.evaluate(card => document.activeElement === card), true);
          const visibility = await target.evaluate(card => {
            const rect = card.getBoundingClientRect();
            const body = card.closest(".column-workspace__body").getBoundingClientRect();
            return {
              visible: rect.left >= 0 && rect.right <= innerWidth && rect.top >= body.top && rect.bottom <= body.bottom,
              pageScroll: scrollY
            };
          });
          assert.deepEqual(visibility, { visible: true, pageScroll: 0 });
          assert.equal(page.url(), initialUrl);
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
          const targetId = `workspace-${noun}-${memberReferences[0]}`;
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

          await buttons.first().focus();
          await target.locator(".progressive-text__content").click();
          await assertNoArrivalFeedback("Clicking a Provider offering must not impersonate member navigation");

          await buttons.first().focus();
          await target.evaluate(card => card.focus());
          await assertNoArrivalFeedback("Programmatic focus must not impersonate member navigation");
        }
        const disclosure = summary.getByRole("button", { name: /^Show more/ });
        await disclosure.scrollIntoViewIfNeeded();
        await disclosure.click();
        assert.equal(page.url(), initialUrl);
        assert.equal(await summary.locator("button button").count(), 0);
      }
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(requests, []);
    } finally { await browser.close(); }
  });
}
}
