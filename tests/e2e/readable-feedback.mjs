import assert from "node:assert/strict";
import { assertForegroundContrast } from "./foreground-contrast.mjs";

/** Verifies text delivery, including clipping that Playwright isVisible accepts. */
export async function assertReadableFeedback(locator) {
  await locator.scrollIntoViewIfNeeded();
  assert.ok(await locator.isVisible(), "Feedback must be visible");
  const problems = await locator.evaluate(element => {
    const problems = [];
    if (!element.textContent.trim()) return ["Feedback is empty"];
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
    if (lines.length === 0) problems.push("Feedback has no text bounds");
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (ancestor.getAttribute("aria-hidden") === "true") problems.push("Feedback is hidden from accessibility");
      if (style.visibility !== "visible" || Number(style.opacity) === 0) problems.push("Feedback is not painted");
      if (style.clip !== "auto" || style.clipPath !== "none") problems.push("Feedback uses clipping");
      const bounds = ancestor.getBoundingClientRect();
      for (const line of lines) {
        if (["hidden", "clip", "auto", "scroll"].includes(style.overflowX) &&
          (line.left < bounds.left - 1 || line.right > bounds.right + 1)) problems.push("Feedback is clipped horizontally");
        if (["hidden", "clip", "auto", "scroll"].includes(style.overflowY) &&
          (line.top < bounds.top - 1 || line.bottom > bounds.bottom + 1)) problems.push("Feedback is clipped vertically");
      }
    }
    return problems;
  });
  assert.deepEqual(problems, [], "Feedback must remain readable and accessible");
  await assertForegroundContrast(locator, 4.5);
}
