import assert from "node:assert/strict";

// For a uniform foreground on solid ancestor surfaces and translucent overlays.
// This does not model descendant colors, pseudo-elements, or overlapping layers.
export async function assertForegroundContrast(locator, minimum) {
  const contrast = await locator.evaluate(button => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    const ancestors = [];
    for (let element = button; element; element = element.parentElement) ancestors.unshift(element);
    context.fillStyle = "white";
    context.fillRect(0, 0, 1, 1);
    for (const element of ancestors) {
      const style = getComputedStyle(element);
      if (style.backgroundImage !== "none" || style.opacity !== "1" || style.filter !== "none" || style.mixBlendMode !== "normal") {
        throw new Error("Contrast fixture requires solid backgrounds and translucent overlays without group opacity or filters");
      }
      context.fillStyle = style.backgroundColor;
      context.fillRect(0, 0, 1, 1);
    }
    const background = context.getImageData(0, 0, 1, 1).data;
    context.fillStyle = getComputedStyle(button).color;
    context.fillRect(0, 0, 1, 1);
    const foreground = context.getImageData(0, 0, 1, 1).data;
    function luminance(color) {
      return [...color].slice(0, 3).map(channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
    }
    const values = [luminance(background), luminance(foreground)].sort((a, b) => a - b);
    return {
      ratio: (values[1] + 0.05) / (values[0] + 0.05),
      element: `${button.tagName.toLowerCase()}.${button.className}: ${(button.textContent ?? "").trim().slice(0, 80)}`
    };
  });
  assert.ok(contrast.ratio >= minimum, `Foreground contrast is ${contrast.ratio.toFixed(2)}:1; expected at least ${minimum}:1 (${contrast.element})`);
}
