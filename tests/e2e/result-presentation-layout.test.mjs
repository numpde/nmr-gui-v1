import { seedRecentlySeenWelcome } from "./returning-visitor-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { chromium, firefox } from "playwright";

const RESULT_REF = `analysis_result:sha256:${"a".repeat(64)}`;
const RESULT_VIEWER_URL =
  `http://127.0.0.1:8080/v1b/jobs/job:one/analysis-results/${RESULT_REF}` +
  "#credential=credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266";
const MINIMUM_NARROW_LIST_HEIGHT_REM = 20;

for (const browserType of [chromium, firefox]) {
  test(`${browserType.name()}: every shared status and action icon renders without font glyphs`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:5177/v1b", { waitUntil: "domcontentloaded" });
      await page.getByRole("main", { name: "Workspace", exact: true }).waitFor();
      const expected = await page.evaluate(async () => {
        const gallery = await import("/tests/e2e/fixtures/icon-gallery.tsx");
        return gallery.show();
      });
      await page.waitForFunction(count => document.querySelectorAll("#icon-gallery svg path").length === count, expected);
      const marks = await page.locator("#icon-gallery svg").evaluateAll(icons => icons.map(icon => {
        const bounds = icon.getBoundingClientRect();
        const path = icon.querySelector("path");
        return { width: bounds.width, height: bounds.height, length: path.getTotalLength(),
          stroke: getComputedStyle(path).stroke, text: icon.textContent };
      }));
      assert.equal(marks.length, expected);
      for (const mark of marks) {
        assert.ok(mark.width > 0 && mark.height > 0 && mark.length > 0, JSON.stringify(mark));
        assert.notEqual(mark.stroke, "none");
        assert.equal(mark.text, "");
      }
    } finally { await browser.close(); }
  });

  test(`${browserType.name()}: result and job text use a loaded fixed-width font`, { timeout: 30_000 }, async () => {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      await seedRecentlySeenWelcome(page);
      await page.goto("http://127.0.0.1:8080/v1b", { waitUntil: "networkidle" });
      const license = await page.request.get("http://127.0.0.1:8080/licenses/liberation-mono-2.1.5.txt");
      assert.equal(license.status(), 200);
      assert.match(await license.text(), /SIL OPEN FONT LICENSE Version 1\.1/);
      const measurements = await page.evaluate(async () => {
        const host = document.createElement("div");
        host.innerHTML = '<section class="result-preview"><pre><span>iiiiiiii</span><span>WWWWWWWW</span></pre></section>' +
          '<pre class="read-only-job-input"><span>iiiiiiii</span><span>WWWWWWWW</span></pre>' +
          '<div class="progressive-text__markdown"><code><span>iiiiiiii</span><span>WWWWWWWW</span></code></div>';
        document.querySelector("main").append(host);
        await document.fonts.ready;
        return {
          fontLoaded: [...document.fonts].some(font => font.family === "NMR Mono" && font.status === "loaded"),
          samples: [...host.querySelectorAll("pre, code")].map(element => {
            const [narrow, wide] = element.querySelectorAll("span");
            return { font: getComputedStyle(element).fontFamily,
              narrow: narrow.getBoundingClientRect().width, wide: wide.getBoundingClientRect().width };
          })
        };
      });
      assert.equal(measurements.fontLoaded, true, "the locally served font must load");
      for (const sample of measurements.samples) {
        assert.match(sample.font, /NMR Mono/);
        assert.ok(Math.abs(sample.narrow - sample.wide) < 0.1, `glyph widths differ: ${JSON.stringify(sample)}`);
      }
    } finally { await browser.close(); }
  });
}

test("browser tools adapt to their containing width", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 844 } });
    await seedRecentlySeenWelcome(page);
    await page.goto(RESULT_VIEWER_URL, { waitUntil: "networkidle" });

    const layout = await page.evaluate(() => {
      function measureBrowserToolsLayout({
        candidates,
        list,
        panes,
        preview
      }) {
        const candidateRect = candidates.getBoundingClientRect();
        const panesRect = panes.getBoundingClientRect();
        const previewRect = preview.getBoundingClientRect();
        return {
          candidateBottom: candidateRect.bottom,
          candidateHeight: candidateRect.height,
          candidateTop: candidateRect.top,
          listClientHeight: list.clientHeight,
          listClientWidth: list.clientWidth,
          listOverflowY: getComputedStyle(list).overflowY,
          listScrollHeight: list.scrollHeight,
          listScrollWidth: list.scrollWidth,
          panesBottom: panesRect.bottom,
          previewHeight: previewRect.height,
          previewRectCount: preview.getClientRects().length,
          previewTop: previewRect.top
        };
      }

      const host = document.createElement("section");
      host.className = "result-postprocessing";
      const panes = document.createElement("div");
      panes.className = "smiles-postprocessing-layout";
      const candidates = document.createElement("section");
      candidates.className = "smiles-candidate-pane";
      const controls = document.createElement("div");
      controls.className = "smiles-candidate-controls";
      controls.textContent = "Candidate controls";
      const results = document.createElement("div");
      results.className = "smiles-candidate-results";
      const filterStatus = document.createElement("p");
      filterStatus.className = "message-hint";
      filterStatus.textContent = "Filter status";
      const list = document.createElement("div");
      list.className = "smiles-candidate-list";
      function populateCandidates(count) {
        list.replaceChildren();
        const group = document.createElement("section");
        group.className = "smiles-candidate-group";
        const items = document.createElement("ol");
        items.className = "smiles-candidate-group-items";
        for (let index = 1; index <= count; index += 1) {
          const row = document.createElement("li");
          row.className = "smiles-candidate-row";
          const candidate = document.createElement("button");
          candidate.className = "smiles-candidate-select";
          const ordinal = document.createElement("span");
          ordinal.className = "smiles-candidate-number";
          ordinal.textContent = `${index}.`;
          const smiles = document.createElement("code");
          smiles.textContent = "C".repeat(80);
          candidate.append(ordinal, smiles);
          const copy = document.createElement("button");
          copy.className = "copy-value-button";
          copy.setAttribute("aria-label", `Copy candidate ${index}`);
          row.append(candidate, copy);
          items.append(row);
        }
        group.append(items);
        list.append(group);
      }
      populateCandidates(30);
      const notes = document.createElement("div");
      notes.className = "smiles-candidate-notes";
      notes.textContent = "Candidate notes";
      results.append(filterStatus, list);
      candidates.append(controls, results, notes);
      const preview = document.createElement("div");
      preview.className = "molecule-depiction molecule-depiction-empty";
      preview.setAttribute("aria-hidden", "true");
      panes.append(candidates, preview);
      host.append(panes);
      document.body.replaceChildren(host);

      host.style.width = "22rem";
      const narrow = measureBrowserToolsLayout({
        candidates,
        list,
        panes,
        preview
      });
      const candidateButtons = list.querySelectorAll(
        "button.smiles-candidate-select"
      );
      const firstCandidate = candidateButtons[0];
      const lastCandidate = candidateButtons[candidateButtons.length - 1];
      firstCandidate.focus();
      const firstFocusVisible = firstCandidate.matches(":focus-visible");
      const listRect = list.getBoundingClientRect();
      const firstRect = firstCandidate.getBoundingClientRect();
      lastCandidate.focus();
      const lastFocusVisible = lastCandidate.matches(":focus-visible");
      const lastRect = lastCandidate.getBoundingClientRect();
      const focusedStyle = getComputedStyle(lastCandidate);
      const requiredFocusInset =
        Number.parseFloat(focusedStyle.outlineWidth) +
        Number.parseFloat(focusedStyle.outlineOffset);
      list.scrollTop = list.scrollHeight;
      const focusNavigation = {
        firstInset: firstRect.top - listRect.top,
        firstFocusVisible,
        lastInset: listRect.bottom - lastRect.bottom,
        lastFocusVisible,
        maxScrollTop: list.scrollHeight - list.clientHeight,
        requiredFocusInset,
        endScrollTop: list.scrollTop
      };
      populateCandidates(2);
      const shortNarrow = measureBrowserToolsLayout({
        candidates,
        list,
        panes,
        preview
      });
      populateCandidates(30);
      preview.classList.remove("molecule-depiction-empty");
      preview.classList.add("molecule-depiction-placeholder");
      preview.removeAttribute("aria-hidden");
      preview.textContent = "Preparing structure";
      const selectedNarrowPreview = {
        height: preview.getBoundingClientRect().height,
        rectCount: preview.getClientRects().length
      };

      preview.textContent = "";
      preview.classList.remove("molecule-depiction-placeholder");
      preview.classList.add("molecule-depiction-empty");
      preview.setAttribute("aria-hidden", "true");
      host.style.width = "50rem";
      const wide = measureBrowserToolsLayout({
        candidates,
        list,
        panes,
        preview
      });
      return {
        narrow,
        focusNavigation,
        rootFontSize: Number.parseFloat(
          getComputedStyle(document.documentElement).fontSize
        ),
        selectedNarrowPreview,
        shortNarrow,
        wide
      };
    });

    assert.equal(layout.narrow.previewRectCount, 0);
    assert.ok(Math.abs(
      layout.narrow.panesBottom - layout.narrow.candidateBottom
    ) <= 1);
    assert.equal(layout.narrow.listOverflowY, "auto");
    assert.ok(layout.narrow.listScrollHeight > layout.narrow.listClientHeight);
    assert.ok(
      layout.narrow.listScrollWidth - layout.narrow.listClientWidth <= 1
    );
    assert.equal(layout.focusNavigation.firstFocusVisible, true);
    assert.equal(layout.focusNavigation.lastFocusVisible, true);
    assert.ok(
      layout.focusNavigation.firstInset >=
        layout.focusNavigation.requiredFocusInset
    );
    assert.ok(
      layout.focusNavigation.lastInset >=
        layout.focusNavigation.requiredFocusInset
    );
    assert.ok(Math.abs(
      layout.focusNavigation.endScrollTop - layout.focusNavigation.maxScrollTop
    ) <= 1);
    assert.ok(
      layout.narrow.listClientHeight >=
        MINIMUM_NARROW_LIST_HEIGHT_REM * layout.rootFontSize
    );
    assert.ok(Math.abs(
      layout.shortNarrow.listClientHeight - layout.shortNarrow.listScrollHeight
    ) <= 1);
    assert.ok(
      layout.shortNarrow.candidateHeight < layout.narrow.candidateHeight
    );
    assert.ok(layout.selectedNarrowPreview.rectCount > 0);
    assert.ok(layout.selectedNarrowPreview.height > 0);
    assert.ok(layout.wide.previewRectCount > 0);
    assert.ok(Math.abs(
      layout.wide.candidateTop - layout.wide.previewTop
    ) <= 1);
    assert.ok(Math.abs(
      layout.wide.candidateHeight - layout.wide.previewHeight
    ) <= 1);
  } finally {
    await browser.close();
  }
});
