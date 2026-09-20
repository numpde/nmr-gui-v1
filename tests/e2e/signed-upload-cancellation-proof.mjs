import assert from "node:assert/strict";

/** Hold authorization while the user cancels; no browser delivery may follow. */
export async function qualifyUploadDownloadCancellation({ page, uploadRef }) {
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  const path = `**/v1/uploads/${uploadRef}/attachment-capability`;
  let intercept;
  const intercepted = new Promise(resolve => { intercept = resolve; });
  const deliveries = [];
  const observe = request => {
    if (request.url().endsWith(`/upload/v1/uploads/${uploadRef}/attachment`)) deliveries.push(request);
  };
  page.context().on("request", observe);
  await page.route(path, route => { intercept(route); });
  try {
    const opened = page.waitForEvent("popup");
    await details.getByRole("button", { name: "Download file", exact: true }).click();
    const popup = await opened;
    const route = await intercepted;
    const closed = popup.waitForEvent("close");
    await details.getByRole("button", { name: "Cancel download", exact: true }).click();
    await closed;
    await route.abort();
    assert.equal(deliveries.length, 0);
    assert.equal(await details.getByRole("button", { name: "Download file", exact: true }).isEnabled(), true);
  } finally {
    await page.unroute(path);
    page.context().off("request", observe);
  }
}
