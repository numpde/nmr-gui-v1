import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertForegroundContrast } from "./foreground-contrast.mjs";

// Inspect direct text owners, so nested metadata and link colors are measured
// against their actual ancestor surfaces rather than the parent's foreground.
async function assertPageTextContrast(page) {
  const indices = await page.locator("body *").evaluateAll(elements => elements.flatMap((element, index) => {
    if (["SCRIPT", "STYLE", "OPTION"].includes(element.tagName) || element.closest('[aria-hidden="true"], :disabled, [aria-disabled="true"]')) return [];
    if (![...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())) return [];
    const style = getComputedStyle(element);
    if (element.getClientRects().length === 0 || style.visibility !== "visible" || style.clip === "rect(0px, 0px, 0px, 0px)") return [];
    return [index];
  }));
  assert.ok(indices.length > 10, "A populated page must exercise its text surfaces");
  for (const index of indices) await assertForegroundContrast(page.locator("body *").nth(index), 4.5);
}

for (const browserType of workspaceBrowsers) {
  for (const pageKind of ["workspace", "result"]) {
    test(`${browserType.name()}: ${pageKind} composes readable surfaces in both themes`, { timeout: 60_000 }, async () => {
      const browser = await browserType.launch();
      try {
        const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, colorScheme: "light" });
        const page = await context.newPage();
        await seedRecentlySeenWelcome(page);
        const route = pageKind === "result"
          ? `/v1b/jobs/job:theme/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:a5de15fa1535a8525d72d9264759d8dc7aeba0d64454cd20ab0152c66294ef71`
          : "/v1b";
        await page.goto(`http://127.0.0.1:5177${route}`, { waitUntil: "networkidle" });
        await page.getByRole("main", { name: pageKind === "result" ? "Result" : "Workspace", exact: true }).waitFor();
        await page.evaluate(async kind => { const fixture = await import("/tests/e2e/fixtures/theme-contrast.tsx"); await fixture.show(kind); }, pageKind);
        await page.getByRole(pageKind === "result" ? "heading" : "list", { name: pageKind === "result" ? "Result content" : "Selected uploads", exact: true }).waitFor();
        for (const theme of ["light", "dark"]) {
          await page.emulateMedia({ colorScheme: theme });
          await page.waitForFunction(theme => document.documentElement.classList.contains(`${theme}-mode`), theme);
          await page.waitForFunction(() => document.getAnimations().every(animation => !(animation instanceof CSSTransition)));
          assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), theme);
          await assertPageTextContrast(page);
          const identityText = page.locator('.detail-card[style] :is(strong, p)').first();
          const styles = await page.evaluate(async () => (await import("/tests/e2e/fixtures/theme-contrast.tsx")).identityStyles());
          const card = identityText.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' detail-card ')][1]");
          const original = await card.getAttribute("style");
          for (const style of styles) {
            await card.evaluate((element, style) => Object.assign(element.style, style), style);
            await assertForegroundContrast(identityText, 4.5);
          }
          await card.evaluate((element, original) => element.setAttribute("style", original), original);
          if (theme === "dark") {
            await card.evaluate(element => { element.style.backgroundColor = "white"; });
            await assert.rejects(() => assertForegroundContrast(identityText, 4.5), /Foreground contrast/);
            await card.evaluate((element, original) => element.setAttribute("style", original), original);
          }
          if (pageKind === "workspace") {
            const action = page.getByRole("button", { name: "Delete fixture", exact: true });
            await action.scrollIntoViewIfNeeded();
            await assertForegroundContrast(action, 3);
            await action.hover();
            await assertForegroundContrast(action, 3);
            await action.click();
            const armed = page.getByRole("button", { name: "Confirm fixture deletion", exact: true });
            await assertForegroundContrast(armed, 3);
            await armed.blur();
          }
        }

      } finally { await browser.close(); }
    });
  }
}

// Persistence belongs to the shipped application; populated contrast fixtures
// above use Vite solely to inject their owned read-only ports.
for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: production theme controls persist and synchronize across pages`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const context = await browser.newContext({ colorScheme: "dark" });
      const routes = ["/v1b", "/v1b", `/v1b/jobs/job:theme/analysis-results/analysis_result:sha256:${"a".repeat(64)}#credential=credential:user:key:v1:a5de15fa1535a8525d72d9264759d8dc7aeba0d64454cd20ab0152c66294ef71`];
      const pages = [];
      for (const route of routes) {
        const page = await context.newPage();
        await seedRecentlySeenWelcome(page);
        pages.push(page);
        await page.goto(`http://127.0.0.1:8080${route}`, { waitUntil: "networkidle" });
        await page.getByTitle("Theme: system", { exact: true }).waitFor();
      }
      for (const [index, mode] of ["light", "dark", "system"].entries()) {
        // Each page must be able to change the shared preference.
        await pages[index].getByRole("button", { name: /^Theme mode/ }).click();
        const effective = mode === "system" ? "dark" : mode;
        for (const page of pages) {
          await page.waitForFunction(theme => document.documentElement.classList.contains(`${theme}-mode`), effective);
          await page.getByTitle(`Theme: ${mode}`, { exact: true }).waitFor();
          assert.equal(await page.evaluate(() => localStorage.getItem("theme")), mode);
          await page.reload();
          await page.getByTitle(`Theme: ${mode}`, { exact: true }).waitFor();
          assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), effective);
        }
      }
    } finally { await browser.close(); }
  });
}
