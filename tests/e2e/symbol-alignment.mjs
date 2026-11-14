import assert from "node:assert/strict";

/** Check visible artwork or a native control against the first line's painted capital center. */
export async function assertSymbolAligned(text, artwork, tolerance = 1.5) {
  const symbol = await artwork.elementHandle();
  assert.ok(symbol, "symbol artwork must exist");
  try {
    const alignment = await text.evaluate((label, path) => {
      const textNode = document.createTreeWalker(label, NodeFilter.SHOW_TEXT).nextNode();
      if (!textNode?.textContent) throw new Error("Alignment requires visible text");
      const range = document.createRange();
      range.setStart(textNode, 0);
      range.setEnd(textNode, [...textNode.textContent][0].length);
      const style = getComputedStyle(label);
      const ruler = document.createElement("span");
      ruler.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;white-space:nowrap";
      ruler.style.font = style.font;
      ruler.style.lineHeight = style.lineHeight;
      ruler.append(range.toString());
      const probe = document.createElement("span");
      probe.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline";
      ruler.append(probe);
      document.body.append(ruler);
      const reference = document.createRange();
      reference.selectNodeContents(ruler.firstChild);
      const baseline = range.getBoundingClientRect().top + probe.getBoundingClientRect().top - reference.getBoundingClientRect().top;
      ruler.remove();
      const context = document.createElement("canvas").getContext("2d");
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const cap = context.measureText("H");
      const bounds = path.getBoundingClientRect();
      return { text: baseline - (cap.actualBoundingBoxAscent - cap.actualBoundingBoxDescent) / 2,
        symbol: bounds.top + bounds.height / 2 };
    }, symbol);
    assert.ok(Math.abs(alignment.text - alignment.symbol) <= tolerance,
      `symbol center ${alignment.symbol} should align with text cap center ${alignment.text}`);
  } finally {
    await symbol.dispose();
  }
}
