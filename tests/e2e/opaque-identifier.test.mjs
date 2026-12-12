import { openRenderedPage, seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBrowsers } from "./workspace-browsers.mjs";

const value = `execution_attempt:${"Wi1m".repeat(20)}36b6`;

async function copyAndAssert(page, button, expected) {
  await page.evaluate(() => { window.copiedValue = undefined; });
  await button.click();
  assert.equal(await page.evaluate(() => window.copiedValue), expected);
}

async function dismissAndAssertFocus(page, notice, returnTarget) {
  await notice.getByRole("button", { name: /^Dismiss notification:/ }).click();
  await notice.waitFor({ state: "hidden" });
  await page.waitForFunction(element => document.activeElement === element, await returnTarget.elementHandle());
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: reference toasts keep exact values and reachable actions without adding page scrollbars`, { timeout: 60_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 720, height: 841 } });
      await seedRecentlySeenWelcome(page);
      page.setDefaultTimeout(5000);
      page.setDefaultNavigationTimeout(15000);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      await page.evaluate(async () => { window.identifiers = await import("/tests/e2e/fixtures/opaque-identifier.tsx"); });
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
        value: { writeText: async text => { window.copiedValue = text; } } }));
      const reference = `analysis_result:sha256:${"0123456789abcdef".repeat(4)}`;
      const dimensions = () => page.evaluate(() => ({
        width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight
      }));
      for (const theme of ["light", "dark"]) {
        await page.evaluate(({ reference, theme }) => {
          document.documentElement.classList.toggle("dark-mode", theme === "dark");
          window.identifiers.showLinked(reference);
          window.copiedValue = undefined;
        }, { reference, theme });
        const trigger = page.getByRole("button", { name: "Show Result reference" });
        await trigger.focus();
        const before = await dimensions();
        await page.keyboard.down("Enter");
        const notice = page.getByRole("group", { name: "Result reference", exact: true });
        await notice.waitFor();
        await page.keyboard.down("Enter");
        await page.keyboard.up("Enter");
        const copy = notice.getByRole("button", { name: "Copy Result reference" });
        assert.equal(await copy.evaluate(element => document.activeElement === element), true);
        assert.equal(await page.evaluate(() => window.copiedValue), undefined, "Opening a reference never copies");
        await page.keyboard.press("Enter");
        assert.equal(await page.evaluate(() => window.copiedValue), reference, "A fresh Copy activation remains available");
        assert.deepEqual(await dimensions(), before, "Opening must not add document scrollbars");
        for (const [width, height, scale] of [[320, 400, 1], [320, 400, 2], [720, 841, 2], [1280, 841, 1]]) {
          await page.setViewportSize({ width, height });
          await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px`; }, scale);
          await settleLayout(page);
          assert.equal(await notice.getByLabel(reference, { exact: true }).textContent(), reference);
          assert.equal(await copy.evaluate(element => document.activeElement === element), true);
          // Traverse the ordinary toast controls, including when its bounded host scrolls.
          await page.keyboard.press("Tab");
          assert.equal(await notice.getByRole("button", { name: /^Dismiss notification:/ })
            .evaluate(element => document.activeElement === element), true);
          await page.keyboard.press("Shift+Tab");
          const reachable = await copy.evaluate(element => {
            const r = element.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && element.contains(hit);
          });
          assert.equal(reachable, true, JSON.stringify({ width, height, scale, theme }));
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        }
        await copyAndAssert(page, copy, reference);
        await notice.getByText("Copied", { exact: true }).waitFor();
        assert.equal(await notice.isVisible(), true, "Copy feedback belongs to the same notice");
        await dismissAndAssertFocus(page, notice, trigger);
        await page.evaluate(() => { document.documentElement.style.fontSize = "16px"; });
        await page.evaluate(() => { window.copiedValue = undefined; });
        await page.keyboard.down("Space");
        await page.keyboard.down("Space");
        await page.keyboard.up("Space");
        await notice.waitFor();
        assert.equal(await page.evaluate(() => window.copiedValue), undefined, "Held Space opens without copying");
        await page.keyboard.press("Space");
        assert.equal(await page.evaluate(() => window.copiedValue), reference);
        await dismissAndAssertFocus(page, notice, trigger);
      }
      await page.setViewportSize({ width: 320, height: 400 });
      const references = Array.from({ length: 5 }, (_, index) => `analysis_result:sha256:${String(index).repeat(64)}`);
      await page.evaluate(references => {
        document.documentElement.style.fontSize = "32px";
        window.identifiers.showLinked(references);
      }, references);
      for (const reference of references) {
        const card = page.locator("article[data-card-reference]").filter({ has: page.getByRole("link", { name: `Open Result ${reference}`, exact: true }) });
        await card.getByRole("button", { name: "Show Result reference" }).focus();
        await page.keyboard.press("Enter");
        const notice = page.getByRole("group", { name: "Result reference", exact: true })
          .filter({ has: page.getByLabel(reference, { exact: true }) });
        await page.keyboard.press("Tab");
        const dismiss = notice.getByRole("button", { name: /^Dismiss notification:/ });
        assert.equal(await dismiss.evaluate(element => document.activeElement === element), true);
        await page.keyboard.press("Shift+Tab");
        await copyAndAssert(page, notice.getByRole("button", { name: "Copy Result reference" }), reference);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      }
      assert.equal(await page.getByRole("group", { name: "Result reference", exact: true }).count(), 4);
      assert.equal(await page.getByRole("region", { name: "Notifications" }).getByLabel(references[0], { exact: true }).count(), 0);
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: identifiers truncate responsively without losing or overlapping text`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, hasTouch: true });
      await seedRecentlySeenWelcome(page);
      page.setDefaultTimeout(5000);
      page.setDefaultNavigationTimeout(15000);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b");
      await page.evaluate(async () => { window.identifiers = await import("/tests/e2e/fixtures/opaque-identifier.tsx"); });
      await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
        value: { writeText: async text => { window.copiedValue = text; } } }));
      const show = (text, copy, width, font) => page.evaluate(args => window.identifiers.show(...args), [text, copy, width, font]);
      for (const font of ["Arial, sans-serif", "Georgia, serif"]) {
        await show(value, "always", 320, font);
        const code = page.getByLabel(value, { exact: true });
        assert.equal(await code.textContent(), value);
        const reveal = page.locator(".opaque-identifier button[aria-expanded]");
        await reveal.waitFor();
        assert.equal(await reveal.getAttribute("aria-label"), `Attempt reference: ${value}`);
        assert.equal(await reveal.locator("code").count(), 1, "The identifier text itself must own disclosure, without a separate chevron.");
        for (const width of [320, 240, 180]) {
          await page.locator(".column-workspace__column").evaluate((element, size) => { element.style.width = `${size}px`; }, width);
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const geometry = await code.evaluate(element => {
            const leading = element.querySelector(".opaque-identifier-value__leading");
            const suffix = element.querySelector(".opaque-identifier-value__trailing");
            const copy = element.closest(".opaque-identifier").querySelector(".copy-value-button");
            const a = leading.getBoundingClientRect(), b = suffix.getBoundingClientRect(), c = copy.getBoundingClientRect();
            return { suffix: suffix.textContent, separated: a.right <= b.left + .5,
              copySeparated: b.right <= c.left + .5 || b.bottom <= c.top + .5,
              contained: b.right <= element.closest("dd").getBoundingClientRect().right + .5 };
          });
          assert.ok(geometry.suffix.length > 0 && value.endsWith(geometry.suffix));
          assert.equal(geometry.separated, true);
          assert.equal(geometry.copySeparated, true);
          assert.equal(geometry.contained, true);
        }
        await copyAndAssert(page, page.getByRole("button", { name: "Copy Attempt reference" }), value);
        await reveal.focus();
        await page.keyboard.press("Enter");
        assert.equal(await reveal.getAttribute("aria-expanded"), "true");
        assert.equal(await code.textContent(), value);
        assert.equal(await code.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
        await page.keyboard.press("Space");
        assert.equal(await reveal.getAttribute("aria-expanded"), "false");
        assert.equal(await reveal.evaluate(element => document.activeElement === element), true);
        await reveal.tap();
        assert.equal(await reveal.getAttribute("aria-expanded"), "true");
        await reveal.tap();
        assert.equal(await page.getByLabel("Card activations").textContent(), "0");
      }
      await show(value, "always", 320);
      await page.getByRole("button", { name: "Copy Attempt reference" }).waitFor();
      await page.setViewportSize({ width: 2600, height: 900 });
      await page.locator(".column-workspace__column").evaluate(element => { element.style.width = "2400px"; });
      await settleLayout(page);
      await assertPreview(page, value);
      const collapsedWidth = await page.locator(".opaque-identifier").evaluate(element => element.getBoundingClientRect().width);
      const budget = await page.locator(".opaque-identifier").evaluate(element => 24 * Number.parseFloat(getComputedStyle(element).fontSize));
      assert.ok(collapsedWidth <= budget + 1, "Wide cards must retain a compact visual identifier budget.");
      await page.getByRole("button", { name: "Copy Attempt reference" }).waitFor();
      await page.locator(".opaque-identifier button[aria-expanded]").click();
      assert.ok(await page.locator(".opaque-identifier").evaluate(element => element.getBoundingClientRect().width) > collapsedWidth,
        "Expansion should use the available card width.");
      assert.equal(await page.getByLabel(value, { exact: true }).innerText(), value);
      await copyAndAssert(page, page.getByRole("button", { name: "Copy Attempt reference" }), value);
      await page.locator(".opaque-identifier button[aria-expanded]").click();
      await settleLayout(page);
      await assertPreview(page, value);
      for (const textScale of [1, 1.5]) {
        await page.evaluate(scale => { document.documentElement.style.fontSize = `${16 * scale}px`; }, textScale);
        const detailValues = await page.evaluate(() => window.identifiers.showDetails());
        await settleLayout(page);
        for (const original of Object.values(detailValues)) {
          const code = page.getByLabel(original, { exact: true });
          const identifier = page.locator(".opaque-identifier").filter({ has: code });
          assert.equal(await code.textContent(), original);
          assert.equal(await identifier.evaluate(element => element.getBoundingClientRect().width <=
            24 * Number.parseFloat(getComputedStyle(element).fontSize) + 1), true);
          await copyAndAssert(page, identifier.getByRole("button", { name: /^Copy / }), original);
        }
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = "16px"; });
      await page.evaluate(text => window.identifiers.showLinked(text), value);
      const resultLink = page.getByRole("link", { name: `Open Result ${value}` });
      assert.equal(await resultLink.locator("button, summary").count(), 0);
      const resultCard = page.locator(".result-details--summary");
      const resultReveal = resultCard.getByRole("button", { name: "Show Result reference" });
      const popups = [];
      page.on("popup", popup => popups.push(popup));
      for (const width of [240, 800]) {
        await resultCard.evaluate((card, size) => { card.parentElement.style.width = `${size}px`; }, width);
        await resultReveal.click();
        const notice = page.getByRole("group", { name: "Result reference", exact: true });
        await notice.waitFor();
        assert.equal(await notice.getByLabel(value, { exact: true }).textContent(), value);
        assert.equal(await notice.getByLabel(value, { exact: true }).evaluate(element =>
          element.scrollWidth <= element.clientWidth + 1), true);
        await copyAndAssert(page, notice.getByRole("button", { name: "Copy Result reference" }), value);
        await dismissAndAssertFocus(page, notice, resultReveal);
      }
      assert.equal(await resultLink.locator(".opaque-identifier").count(), 0);
      assert.equal(popups.length, 0, "Reference actions must not open the Result");
      assert.equal(await resultLink.getAttribute("href"), "#result");
      const [opened] = await Promise.all([
        page.waitForEvent("popup"),
        resultLink.getByText("Result", { exact: true }).click()
      ]);
      await opened.close();
      await show("abcd", "never", 320);
      assert.equal(await page.locator(".opaque-identifier-value").innerText(), "abcd");
      await show("job:Wi1m36b6", "always", 320);
      await settleLayout(page);
      assert.equal(await page.locator(".opaque-identifier button[aria-expanded]").count(), 0);
      await copyAndAssert(page, page.getByRole("button", { name: "Copy Attempt reference" }), "job:Wi1m36b6");
      await page.setViewportSize({ width: 640, height: 900 });
      await show(`schema:${"🧪".repeat(20)}36b6`, "never", 240);
      await page.getByRole("button", { name: /^Attempt reference: schema:/ }).waitFor();
      await page.evaluate(() => { document.body.style.zoom = "2"; });
      const zoomReveal = page.locator(".opaque-identifier button[aria-expanded]");
      await zoomReveal.tap();
      assert.equal(await zoomReveal.getAttribute("aria-expanded"), "true");
      assert.equal(await page.locator(".opaque-identifier-value").evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
      assert.equal(await page.getByRole("button", { name: "Copy Attempt reference" }).count(), 0);
    } finally { await browser.close(); }
  });
}

async function settleLayout(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function assertPreview(page, value) {
  // Fitting can replace the text wrapper. Wait for a usable collapsed disclosure
  // and measure from its stable owner, not a detached code node.
  const identifier = page.locator(".opaque-identifier")
    .filter({ has: page.getByLabel(value, { exact: true }) })
    .filter({ has: page.locator('button[aria-expanded="false"]:not([aria-disabled="true"])') });
  await identifier.waitFor();
  const observed = await identifier.evaluate(identifier => {
    const element = identifier.querySelector(".opaque-identifier-value");
    const leading = element.querySelector(".opaque-identifier-value__leading");
    const trailing = element.querySelector(".opaque-identifier-value__trailing");
    const clip = element.querySelector(".opaque-identifier-value__clip");
    const lane = element.parentElement.getBoundingClientRect();
    const text = element.getBoundingClientRect();
    return { original: element.textContent, start: leading.textContent, end: trailing.textContent,
      fits: text.left >= lane.left - 0.1 && text.right <= lane.right + 0.1 &&
        trailing.getBoundingClientRect().right <= lane.right + 0.1,
      leadingWidth: leading.getBoundingClientRect().width, trailingWidth: trailing.getBoundingClientRect().width,
      gap: trailing.getBoundingClientRect().left - clip.getBoundingClientRect().right,
      overflowing: clip.scrollWidth > clip.clientWidth,
      ellipsis: getComputedStyle(clip).textOverflow,
      middleHidden: element.querySelector(".opaque-identifier-value__omission").hidden };
  });
  assert.equal(observed.original, value);
  assert.equal(observed.fits, true, JSON.stringify(observed));
  assert.equal(observed.ellipsis, "ellipsis");
  assert.equal(observed.overflowing, true);
  assert.equal(observed.middleHidden, false);
  assert.ok(Math.abs(observed.gap) <= 1, `the suffix must meet the ellipsis: ${JSON.stringify(observed)}`);
  const clusters = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value)];
  const boundaries = new Set([...clusters.map(item => item.index), value.length]);
  assert.ok(observed.start.length > 0 && observed.end.length > 0);
  assert.equal(value.startsWith(observed.start) && value.endsWith(observed.end), true);
  assert.equal(boundaries.has(observed.start.length), true, "beginning ends at a whole grapheme");
  assert.equal(boundaries.has(value.length - observed.end.length), true, "ending begins at a whole grapheme");
  assert.ok(observed.start.length + observed.end.length < value.length, "ellipsis represents omitted text");
  return observed;
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: universal identifier fitting and disclosure lifetimes`, { timeout: 60_000 }, async t => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 1000 }, hasTouch: true });
      await seedRecentlySeenWelcome(page);
      page.setDefaultTimeout(5000);
      await openRenderedPage(page, "http://127.0.0.1:5177/v1b", { timeout: 15000 });
      await page.evaluate(async () => { window.identifiers = await import("/tests/e2e/fixtures/opaque-identifier.tsx"); });
      const show = async (value, width = 240, font = "Arial, sans-serif", hidden = false) => {
        await page.evaluate(args => window.identifiers.show(...args), [value, "always", width, font, hidden]);
        await settleLayout(page);
      };

      await t.test("opening Result details does not overshoot or move the reference control", async () => {
        for (const width of [220, 300, 360, 520]) {
          await page.evaluate(width => window.identifiers.showResultSummary(width), width);
          const card = page.locator(".result-details--summary");
          const identifier = card.locator(".reference-button");
          await identifier.waitFor();
          await settleLayout(page);
          const snapshot = () => identifier.evaluate(element => {
            const bounds = element.getBoundingClientRect();
            return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
          });
          const before = await snapshot();
          await card.evaluate(element => {
            const heights = [];
            const sample = () => {
              if (!element.querySelector(".disclosure-region__content").hidden) heights.push(element.getBoundingClientRect().height);
            };
            const observer = new MutationObserver(sample);
            observer.observe(element, { attributes: true, childList: true, characterData: true, subtree: true });
            const resize = new ResizeObserver(sample);
            resize.observe(element);
            window.resultCardTrace = { heights, stop() { observer.disconnect(); resize.disconnect(); } };
          });
          await card.getByRole("button", { name: "Additional Result details" }).click();
          await settleLayout(page);
          assert.deepEqual(await snapshot(), before, `Result width ${width}px`);
          const heights = await page.evaluate(() => {
            const trace = window.resultCardTrace;
            trace.stop();
            delete window.resultCardTrace;
            return trace.heights;
          });
          const finalHeight = (await card.boundingBox()).height;
          assert.ok(heights.length > 0, "opening must produce measured card states");
          assert.ok(heights.every(height => height <= finalHeight + 0.5),
            `Result width ${width}px: card grew then contracted: ${heights.join(", ")} -> ${finalHeight}`);
        }
      });

      await t.test("a short inline value keeps its surrounding sentence on one line", async () => {
        await page.evaluate(() => window.identifiers.show("job:short", "never", 520, "Arial, sans-serif", false, true));
        await settleLayout(page);
        const boxes = await page.locator("#inline-proof").evaluate(paragraph => [...paragraph.children].map(element => {
          const range = document.createRange();
          range.selectNodeContents(element.matches(".opaque-identifier") ? element.querySelector(".opaque-identifier-value") : element);
          const { left, right, top } = range.getBoundingClientRect();
          return { left, right, top };
        }));
        assert.equal(boxes.length, 3);
        assert.ok(Math.abs(boxes[0].top - boxes[1].top) <= 1 && Math.abs(boxes[1].top - boxes[2].top) <= 1);
        assert.ok(boxes[0].right <= boxes[1].left + 1 && boxes[1].right <= boxes[2].left + 1);
      });

      await t.test("both cuts preserve combining, joined emoji and flags", async () => {
        for (const cluster of ["é", "👩‍🔬", "🇰🇪", "👍🏽"]) {
          const value = cluster.repeat(40);
          await show(value);
          await assertPreview(page, value);
        }
      });

      await t.test("the complete value remains ordinary selectable DOM text when abbreviated", async () => {
        await show(value);
        const text = page.locator(".opaque-identifier-value");
        assert.equal(await text.innerText(), value);
        const selected = await text.evaluate(element => {
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(element);
          selection.removeAllRanges();
          selection.addRange(range);
          return selection.toString();
        });
        assert.equal(selected, value);
        await page.evaluate(() => window.getSelection().removeAllRanges());
      });

      await t.test("dragging across the abbreviated value selects continuous text", async () => {
        await show(value);
        const text = page.locator(".opaque-identifier-value");
        const bounds = await text.boundingBox();
        assert.ok(bounds);
        await page.mouse.move(bounds.x + 1, bounds.y + bounds.height / 2);
        await page.mouse.down();
        await page.mouse.move(bounds.x + bounds.width - 1, bounds.y + bounds.height / 2, { steps: 12 });
        await page.mouse.up();
        const selected = await page.evaluate(() => window.getSelection().toString());
        assert.ok(selected.length > 0);
        assert.ok(value.includes(selected), "the selection must be a continuous part of the original value");
        assert.equal(await page.getByLabel("Card activations").textContent(), "0");
        await page.evaluate(() => window.getSelection().removeAllRanges());
      });

      await t.test("proportional ends balance by width rather than count", async () => {
        const value = "W".repeat(40) + "i".repeat(100);
        await show(value, 320, "Georgia, serif");
        const preview = await assertPreview(page, value);
        assert.ok(preview.start.length < preview.end.length, JSON.stringify(preview));
        assert.ok(Math.abs(preview.leadingWidth - preview.trailingWidth) < 25, JSON.stringify(preview));
      });

      await t.test("hidden mount and repeated column resizing refit without clipping", async () => {
        const value = "any:prefix/" + "Wi1m".repeat(25) + "/document.txt";
        await show(value, 240, "Arial, sans-serif", true);
        await page.evaluate(() => { document.body.firstElementChild.hidden = false; });
        await settleLayout(page);
        for (const width of [180, 480, 200, 320]) {
          await page.locator(".column-workspace__column").evaluate((element, width) => { element.style.width = `${width}px`; }, width);
          await settleLayout(page);
          await assertPreview(page, value);
        }
      });

      await t.test("tiny space wraps the original instead of showing only an ellipsis", async () => {
        const value = "WWWWWWWWWWWWWWWWWWWW";
        await show(value, 90);
        assert.equal(await page.locator(".opaque-identifier-value").innerText(), value);
        assert.equal(await page.locator(".opaque-identifier button[aria-expanded]").count(), 0);
        assert.equal(await page.locator(".opaque-identifier__text").evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
      });

      await t.test("selecting expanded text does not collapse or activate its card", async () => {
        await show(value);
        const disclosure = page.locator(".opaque-identifier button[aria-expanded]");
        await disclosure.click();
        const box = await page.locator(".opaque-identifier-value__leading").boundingBox();
        assert.ok(box !== null);
        await page.mouse.move(box.x + 1, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + Math.min(35, box.width - 1), box.y + box.height / 2, { steps: 8 });
        await page.mouse.up();
        assert.ok((await page.evaluate(() => window.getSelection().toString())).length > 0,
          "the pointer must actually select identifier text");
        assert.equal(await disclosure.getAttribute("aria-expanded"), "true");
        assert.equal(await page.getByLabel("Card activations").textContent(), "0");
        await disclosure.focus();
        await page.keyboard.press("Space");
        assert.equal(await disclosure.getAttribute("aria-expanded"), "false", "keyboard toggling remains available with a selection");
        await page.evaluate(() => window.getSelection().removeAllRanges());
      });

      await t.test("focused text survives a resize that makes abbreviation unnecessary", async () => {
        const value = "execution_attempt:1234567890";
        await show(value, 170);
        const disclosure = page.locator(".opaque-identifier button[aria-expanded]");
        await disclosure.focus();
        await page.setViewportSize({ width: 2600, height: 1000 });
        await page.locator(".column-workspace__column").evaluate(element => { element.style.width = "2400px"; });
        await page.waitForFunction(() => document.querySelector('.opaque-identifier button[aria-expanded]')?.getAttribute("aria-disabled") === "true");
        assert.equal(await disclosure.evaluate(element => document.activeElement === element), true);
        assert.equal(await page.locator(".opaque-identifier-value").innerText(), value);
        assert.equal(await disclosure.getAttribute("aria-disabled"), "true");
        await page.keyboard.press("Enter");
        await page.keyboard.press("Space");
        assert.equal(await disclosure.getAttribute("aria-expanded"), "false");
        assert.equal(await disclosure.evaluate(element => document.activeElement === element), true);
        assert.equal(await page.getByLabel("Card activations").textContent(), "0");
        await page.keyboard.press("Tab");
        assert.equal(await page.locator(".opaque-identifier button[aria-expanded]").count(), 0);
        await page.setViewportSize({ width: 1200, height: 1000 });
      });

      await t.test("a late font refits a fixed-width column", async () => {
        let release;
        let requested;
        const gate = new Promise(resolve => { release = resolve; });
        let requestTimeout;
        const request = new Promise((resolve, reject) => {
          requestTimeout = setTimeout(() => reject(new Error("The late-font request did not reach its controlled route within five seconds.")), 5000);
          requested = () => { clearTimeout(requestTimeout); resolve(); };
        });
        await page.route("**/Inter-Regular.woff2?identifier-proof", async route => {
          requested(); await gate; await route.continue();
        });
        try {
          await page.evaluate(() => {
            const face = new FontFace("IdentifierLate", 'url("/src/assets/fonts/inter-4.1/Inter-Regular.woff2?identifier-proof")');
            document.fonts.add(face);
            window.identifierFontLoaded = face.load().then(() => true);
          });
          const text = "Wi1m".repeat(50);
          await show(text, 240, "IdentifierLate, Georgia, serif");
          await request;
          await assertPreview(page, text);
          const before = await page.locator(".opaque-identifier__measure").first().evaluate(element => element.getBoundingClientRect().width);
          release();
          await page.evaluate(() => window.identifierFontLoaded);
          await settleLayout(page);
          const after = await page.locator(".opaque-identifier__measure").first().evaluate(element => element.getBoundingClientRect().width);
          assert.notEqual(after, before, "the font proof must change actual text metrics");
          await assertPreview(page, text);
        } finally {
          clearTimeout(requestTimeout);
          release();
          await page.unroute("**/Inter-Regular.woff2?identifier-proof");
        }
      });
    } finally { await browser.close(); }
  });
}
