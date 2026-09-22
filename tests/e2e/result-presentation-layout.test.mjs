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
      const guidance = document.createElement("div");
      guidance.className = "message-hint smiles-filter-guidance";
      guidance.append(
        Object.assign(document.createElement("p"), {
          textContent: "Formula guidance"
        }),
        Object.assign(document.createElement("p"), {
          textContent: "Grouping guidance"
        })
      );
      const filterStatus = document.createElement("p");
      filterStatus.className = "message-hint smiles-filter-status";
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
      candidates.append(controls, guidance, filterStatus, list, notes);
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
