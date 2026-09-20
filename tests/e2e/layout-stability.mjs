import assert from "node:assert/strict";

/**
 * Checks declared stable elements around a state-only transition. The caller
 * must expose the intermediate state before returning; waiting only for the
 * final result can miss a temporary jump. Intentional content growth and press
 * transforms belong in separate assertions, not in these visual bounds.
 */
export async function assertStableLayout(anchors, transition, context) {
  assert.ok(Object.keys(anchors).length > 0, `${context}: no layout anchors`);
  const before = await measure(anchors, context);
  await transition();
  const after = await measure(anchors, context);
  for (const name of Object.keys(anchors)) {
    assert.deepEqual(after[name], before[name], `${context}: ${name} moved or resized`);
  }
}

async function measure(anchors, context) {
  const result = {};
  for (const [name, locator] of Object.entries(anchors)) {
    assert.equal(await locator.count(), 1, `${context}: ${name} must identify one element`);
    assert.ok(await locator.isVisible(), `${context}: ${name} must be visible`);
    const bounds = await locator.boundingBox();
    assert.ok(bounds !== null && bounds.width > 0 && bounds.height > 0,
      `${context}: ${name} must have measurable bounds`);
    result[name] = bounds;
  }
  return result;
}
