import assert from "node:assert/strict";
import test from "node:test";

import { chromium } from "playwright";

const RESULT_REF = `analysis_result:sha256:${"a".repeat(64)}`;
const RESULT_VIEWER_URL =
  `http://127.0.0.1:8080/v1b/jobs/job:one/analysis-results/${RESULT_REF}` +
  "#credential=credential:user:test-user:initial";
const MINIMUM_NARROW_LIST_HEIGHT_REM = 20;

test("browser tools adapt to their containing width", {
  timeout: 30_000
}, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 844 } });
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
          listOverflowY: getComputedStyle(list).overflowY,
          listScrollHeight: list.scrollHeight,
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
      const list = document.createElement("div");
      list.className = "smiles-candidate-list";
      function populateCandidates(count) {
        list.replaceChildren();
        for (let index = 1; index <= count; index += 1) {
          const candidate = document.createElement("p");
          candidate.textContent = `Candidate ${index}`;
          list.append(candidate);
        }
      }
      populateCandidates(30);
      const notes = document.createElement("div");
      notes.className = "smiles-candidate-notes";
      notes.textContent = "Candidate notes";
      candidates.append(controls, list, notes);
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
