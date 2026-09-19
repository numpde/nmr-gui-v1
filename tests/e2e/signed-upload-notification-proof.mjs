import assert from "node:assert/strict";

/** A delayed real save creates a toast while keyboard focus remains on the oldest one. */
export async function qualifyUploadNotificationFocus({ page, origin, uploadRef, description }) {
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  const notifications = page.getByRole("region", { name: "Notifications", exact: true });
  const controls = notifications.getByRole("button");
  while (await controls.count() > 0) await controls.first().click();
  const field = details.getByLabel("Upload description", { exact: true });
  const save = details.getByRole("button", { name: "Save description", exact: true });
  for (let index = 0; index < 4; index += 1) {
    await field.fill(`${description} focus proof ${index}`);
    await save.click();
    await save.and(page.locator('[aria-busy="false"]')).waitFor();
  }
  assert.equal(await controls.count(), 4);
  const oldest = await controls.first().getAttribute("data-notification-id");
  const neighbor = await controls.nth(1).getAttribute("data-notification-id");
  const session = await page.context().newCDPSession(page);
  let timeout;
  try {
    await session.send("Fetch.enable", {
      patterns: [{ urlPattern: `${origin}/v1/uploads/${uploadRef}`, requestStage: "Response" }]
    });
    const response = new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("The description save response did not arrive.")), 10_000);
      session.once("Fetch.requestPaused", resolve);
    });
    await field.fill(description);
    await save.click();
    const event = await response;
    assert.equal(event.request.method, "PATCH");
    assert.equal(event.responseStatusCode, 200);
    await notifications.locator(`button[data-notification-id="${oldest}"]`).focus();
    await session.send("Fetch.continueResponse", { requestId: event.requestId });
    await notifications.locator(`button[data-notification-id="${oldest}"]`).waitFor({ state: "detached" });
    await page.waitForFunction(id => document.activeElement?.getAttribute("data-notification-id") === id, neighbor);
    assert.equal(await field.inputValue(), description);
  } finally {
    clearTimeout(timeout);
    await session.detach();
  }
}
