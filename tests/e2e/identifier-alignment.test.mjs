import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { PNG } from "pngjs";
import { workspaceBrowsers } from "./workspace-browsers.mjs";
import { assertSymbolAligned } from "./symbol-alignment.mjs";

// A project tolerance for subpixel layout, not an optical-alignment standard.
const TOLERANCE = 1;
function aligned(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) <= TOLERANCE,
    `${label}: expected ${expected.toFixed(2)} CSS px, received ${actual.toFixed(2)}`);
}

async function measure(page) {
  return page.locator("#identifier-card").evaluate(card => {
    const before = card.getBoundingClientRect();
    function firstCharacter(element) {
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
      if (text === null || text.textContent.length === 0) throw new Error("Alignment fixture needs text.");
      const range = document.createRange();
      range.setStart(text, 0); range.setEnd(text, [...text.textContent][0].length);
      return range;
    }
    function baseline(element) {
      const actual = firstCharacter(element);
      const style = getComputedStyle(element);
      const ruler = document.createElement("span");
      ruler.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;white-space:nowrap";
      ruler.style.font = style.font;
      ruler.style.lineHeight = style.lineHeight;
      ruler.style.fontVariationSettings = style.fontVariationSettings;
      ruler.style.fontFeatureSettings = style.fontFeatureSettings;
      ruler.append(actual.toString());
      const probe = document.createElement("span");
      probe.style.cssText = "display:inline-block;width:0;height:0;margin:0;padding:0;border:0;vertical-align:baseline";
      ruler.append(probe);
      document.body.append(ruler);
      const reference = document.createRange();
      reference.selectNodeContents(ruler.firstChild);
      const offset = probe.getBoundingClientRect().top - reference.getBoundingClientRect().top;
      ruler.remove();
      // Measure the real first glyph without inserting a wrap opportunity into the value.
      return actual.getBoundingClientRect().top + offset;
    }
    const rect = element => {
      const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
      return { x, y, width, height, right, bottom };
    };
    const code = card.querySelector(".opaque-identifier-value");
    const leading = code.querySelector(".opaque-identifier-value__leading");
    const trailing = code.querySelector(".opaque-identifier-value__trailing");
    const rows = ["updated", "started", "reference"].map(key => {
      const merged = key === "reference";
      const value = merged ? card.querySelector('dd[aria-label="Reference"]')
        : card.querySelector(`[data-alignment-value="${key}"]`);
      const label = merged ? value.previousElementSibling : card.querySelector(`[data-alignment-label="${key}"]`);
      const text = merged ? leading : value;
      return { key, merged, label: rect(label), value: rect(value),
        labelBaseline: merged ? null : baseline(label),
        labelX: merged ? null : firstCharacter(label).getBoundingClientRect().left,
        textX: firstCharacter(text).getBoundingClientRect().left, valueBaseline: baseline(text) };
    });
    const style = getComputedStyle(leading);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const cap = context.measureText("H");
    const capCenter = baseline(leading) - (cap.actualBoundingBoxAscent - cap.actualBoundingBoxDescent) / 2;
    const icons = [...card.querySelectorAll(".opaque-identifier button svg")].map(svg => {
      const box = svg.getBBox();
      const center = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(svg.getScreenCTM());
      return { label: svg.closest("button").getAttribute("aria-label"),
        center: { x: center.x, y: center.y }, button: rect(svg.closest("button")) };
    });
    const status = card.querySelector(".status-display");
    const statusLabel = status.lastElementChild;
    const statusStyle = getComputedStyle(statusLabel);
    context.font = `${statusStyle.fontStyle} ${statusStyle.fontWeight} ${statusStyle.fontSize} ${statusStyle.fontFamily}`;
    const statusCap = context.measureText("H");
    const statusCapCenter = baseline(statusLabel) - (statusCap.actualBoundingBoxAscent - statusCap.actualBoundingBoxDescent) / 2;
    const statusSvg = status.querySelector("svg");
    const statusBox = statusSvg.querySelector("path").getBoundingClientRect();
    const statusCenter = statusBox.top + statusBox.height / 2;
    return { rows, facts: rect(card.querySelector(".detail-facts")), icons, capCenter, code: rect(code), leading: rect(leading), trailing: rect(trailing),
      statusCapCenter, statusCenter,
      trailingBaseline: baseline(trailing), expanded: card.querySelector(".opaque-identifier").dataset.expanded === "true",
      gridColumns: getComputedStyle(card.querySelector(".detail-facts")).gridTemplateColumns.split(" ").length,
      overflow: code.scrollWidth > code.clientWidth + 1,
      fontSize: Number.parseFloat(style.fontSize),
      measurementChangedLayout: before.width !== card.getBoundingClientRect().width || before.height !== card.getBoundingClientRect().height };
  });
}

async function show(page, options) {
  await page.evaluate(options => window.identifiers.showAlignment(options), options);
  await page.locator(".opaque-identifier button[aria-expanded]").waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
}

function assertRows(metrics) {
  assert.equal(metrics.measurementChangedLayout, false, "baseline measurement must not change the card layout");
  const [updated, , reference] = metrics.rows;
  for (const row of metrics.rows) {
    if (row.merged) {
      aligned(row.value.x, metrics.facts.x, "reference spans from the metadata start");
      aligned(row.value.right, metrics.facts.right, "reference spans to the metadata end");
      assert.ok(row.label.width <= 1 && row.label.height <= 1, "reference has no visible caption cell");
      continue;
    }
    aligned(row.textX, updated.textX, `${row.key}: shared value column`);
    if (metrics.gridColumns === 2) {
      aligned(row.valueBaseline, row.labelBaseline, `${row.key}: first text baseline`);
    } else {
      aligned(row.textX, row.labelX, `${row.key}: stacked left edge`);
      assert.ok(row.value.y >= row.label.bottom - TOLERANCE, `${row.key}: value follows its label`);
    }
  }
  if (!metrics.expanded) {
    aligned(metrics.trailingBaseline, reference.valueBaseline, "identifier beginning and suffix baseline");
    assert.ok(metrics.leading.right <= metrics.trailing.x + TOLERANCE, "beginning and suffix must not overlap");
  }
  assert.equal(metrics.overflow, false, "the code box must not overflow its available width");
}

function assertIcons(metrics) {
  aligned(metrics.statusCenter, metrics.statusCapCenter, "status artwork: first-line cap-height guide");
  for (const icon of metrics.icons) {
    // Cap-height centering is the proposed optical guide; screenshot review must approve it.
    aligned(icon.center.y, metrics.capCenter, `${icon.label}: first-line cap-height guide`);
    assert.ok(icon.button.y + icon.button.height / 2 < metrics.rows[2].valueBaseline + metrics.fontSize,
      `${icon.label}: controls stay by the first line, not the middle of wrapped text`);
  }
  for (let index = 1; index < metrics.icons.length; index++) {
    const previous = metrics.icons[index - 1];
    const current = metrics.icons[index];
    assert.ok(previous.button.right <= current.button.x + TOLERANCE ||
      previous.button.bottom <= current.button.y + TOLERANCE, "control hit targets must not overlap");
  }
}

for (const browserType of workspaceBrowsers) {
  test(`${browserType.name()}: fact-row alignment across widths, text sizes and expansion`, { timeout: 60_000 }, async t => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1100, height: 1000 }, deviceScaleFactor: 1 });
      await seedRecentlySeenWelcome(page);
      page.setDefaultTimeout(5000);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "networkidle", timeout: 15000 });
      await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
      await page.evaluate(async () => { window.identifiers = await import("/tests/e2e/fixtures/opaque-identifier.tsx"); });
      for (const font of ["system-ui, sans-serif", "Arial, sans-serif", "Georgia, serif"]) {
        for (const { width, textScale } of [{ width: 520, textScale: 1 }, { width: 320, textScale: 1 },
          { width: 1000, textScale: 2 }, { width: 320, textScale: 2 }]) {
          for (const expanded of [false, true]) {
            await t.test(`${font}, ${width}px, ${textScale * 100}% text, ${expanded ? "expanded" : "compact"}`, async t => {
              await page.setViewportSize({ width: Math.max(320, width), height: 1000 });
              await show(page, { width, textScale, font });
              if (expanded) await page.locator(".opaque-identifier button[aria-expanded]").click();
              const metrics = await measure(page);
              t.diagnostic(JSON.stringify(metrics));
              // Separate subtests keep a baseline failure from hiding icon or reflow failures.
              await t.test("columns, baselines and containment", () => assertRows(metrics));
              await t.test("artwork and first-line control placement", () => assertIcons(metrics));
              await t.test("shared symbol alignment contract", () => assertSymbolAligned(
                page.locator(".status-display > span").last(), page.locator(".status-display svg path")
              ));

            });
          }
        }
      }
      await t.test("empty captions merge metadata columns and populated captions restore them", async () => {
        await page.setViewportSize({ width: 1100, height: 1000 });
        const samples = await page.evaluate(() => {
          const host = document.createElement("div");
          host.className = "detail-card";
          host.style.containerType = "inline-size";
          host.innerHTML = '<dl class="detail-facts"><dt>First</dt><dd>one</dd><dt></dt><dd>two</dd><dt>Third</dt><dd>three</dd></dl>';
          document.body.append(host);
          const list = host.firstElementChild;
          const caption = list.children[2];
          const value = list.children[3];
          const otherValue = list.children[1];
          function measure(state, width) {
            const bounds = element => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height }; };
            return { state, width, list: bounds(list), caption: bounds(caption), value: bounds(value), otherValue: bounds(otherValue) };
          }
          const samples = [];
          for (const width of [15, 25]) {
            host.style.width = `${width}rem`;
            caption.replaceChildren();
            samples.push(measure("empty", width));
            caption.textContent = "Method";
            samples.push(measure("populated", width));
            caption.replaceChildren();
            samples.push(measure("empty again", width));
          }
          host.remove();
          return samples;
        });
        for (const sample of samples) {
          if (sample.state === "populated") {
            aligned(sample.value.left, sample.otherValue.left, "populated captions share the normal value column");
            assert.ok(sample.caption.width > 0 && sample.caption.height > 0, "populated captions remain visible");
            if (sample.width === 25) assert.ok(sample.value.left > sample.list.left + TOLERANCE,
              "a populated caption must retain its own column");
          } else {
            aligned(sample.value.left, sample.list.left, "an empty caption lets its value start at the metadata edge");
            aligned(sample.value.right, sample.list.right, "an empty caption lets its value fill the metadata width");
            assert.equal(sample.caption.width * sample.caption.height, 0, "empty captions occupy no space");
          }
        }
      });
      await t.test("baseline measurement rejects a 2px shift in an otherwise aligned neighboring row", async () => {
        await page.setViewportSize({ width: 700, height: 1000 });
        await show(page, { width: 520 });
        const before = (await measure(page)).rows[0];
        aligned(before.valueBaseline, before.labelBaseline, "calibration baseline");
        await page.locator('[data-alignment-value="updated"]').evaluate(element => {
          element.style.display = "inline-block";
          element.style.transform = "translateY(2px)";
        });
        const after = (await measure(page)).rows[0];
        assert.throws(() => aligned(after.valueBaseline, after.labelBaseline, "injected baseline drift"), /injected baseline drift/);
      });
      await t.test("column measurement rejects a 2px horizontal text shift", async () => {
        await page.setViewportSize({ width: 700, height: 1000 });
        await show(page, { width: 520 });
        const before = await measure(page);
        aligned(before.rows[0].textX, before.rows[1].textX, "calibration value column");
        await page.locator('[data-alignment-value="updated"]').evaluate(element => {
          element.style.display = "inline-block";
          element.style.transform = "translateX(2px)";
        });
        const after = await measure(page);
        assert.throws(() => aligned(after.rows[0].textX, after.rows[1].textX, "injected horizontal drift"), /injected horizontal drift/);
      });
      await t.test("artwork measurement and cropped screenshots reject a 2px icon shift", async () => {
        await page.setViewportSize({ width: 700, height: 1000 });
        await show(page, { width: 520 });
        await page.mouse.move(-1, -1);
        const card = page.locator("#identifier-card");
        const before = await measure(page);
        const beforeCopy = before.icons.find(icon => icon.label === "Copy Attempt reference");
        assert.ok(beforeCopy, "fixture needs copy artwork");
        aligned(beforeCopy.center.y, before.capCenter, "calibration artwork guide");
        const shift = beforeCopy.center.y < before.capCenter ? -2 : 2;
        const screenshot = () => card.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
        const initial = PNG.sync.read(await screenshot());
        const repeat = PNG.sync.read(await screenshot());
        assert.deepEqual(repeat.data, initial.data, "the static cropped fixture must render deterministically");
        await page.locator(".copy-value-button svg").evaluate((element, shift) => {
          element.style.transform = `translateY(${shift}px)`;
        }, shift);
        const after = await measure(page);
        const afterCopy = after.icons.find(icon => icon.label === "Copy Attempt reference");
        assert.throws(() => aligned(afterCopy.center.y, after.capCenter, "injected artwork drift"), /injected artwork drift/);
        const shifted = PNG.sync.read(await screenshot());
        assert.equal(shifted.width, initial.width);
        assert.equal(shifted.height, initial.height);
        assert.notDeepEqual(shifted.data, initial.data, "a 2px artwork shift must change the cropped screenshot");
        // This is a detector counterexample, not approval of the current defective layout as a golden image.
      });
      await t.test("status measurement rejects a 2px artwork shift", async () => {
        await show(page, { width: 520 });
        const before = await measure(page);
        aligned(before.statusCenter, before.statusCapCenter, "calibration status guide");
        const shift = before.statusCenter < before.statusCapCenter ? -2 : 2;
        await page.locator(".status-display svg").evaluate((svg, offset) => {
          svg.style.translate = `0 ${offset}px`;
        }, shift);
        const after = await measure(page);
        assert.throws(() => aligned(after.statusCenter, after.statusCapCenter, "injected status drift"), /injected status drift/);
        await assert.rejects(assertSymbolAligned(
          page.locator(".status-display > span").last(), page.locator(".status-display svg path"), 1
        ), /symbol center/);
      });
      await t.test("status artwork stays beside the first line of a wrapped label", async () => {
        await show(page, { width: 320 });
        const lineCount = await page.locator(".status-display").evaluate(status => {
          status.style.maxWidth = "90px";
          const label = status.lastElementChild;
          label.textContent = "Failed while processing this attempt";
          const range = document.createRange();
          range.selectNodeContents(label);
          return range.getClientRects().length;
        });
        assert.ok(lineCount > 1, "the status label must wrap");
        const metrics = await measure(page);
        aligned(metrics.statusCenter, metrics.statusCapCenter, "wrapped status first-line guide");
      });
    } finally { await browser.close(); }
  });
}
