import assert from "node:assert/strict";

/** A rejected delivery credential must produce safe HTML without replacing the workspace. */
export async function qualifyUploadDownloadFailure(page, uploadRef) {
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  const description = details.getByLabel("Upload description", { exact: true });
  const original = await description.inputValue();
  const draft = `${original} — unsaved edit`;
  await description.fill(draft);
  const issuancePath = `**/v1/uploads/${uploadRef}/attachment-capability`;
  await page.route(issuancePath, async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    const grant = await response.json();
    await route.fulfill({ response, json: { ...grant, capability: "invalid-test-authorization" } });
  });
  let popup;
  try {
    const opened = page.waitForEvent("popup");
    const delivered = page.context().waitForEvent("response", {
      predicate: response => response.url().endsWith(`/upload/v1/uploads/${uploadRef}/attachment`)
    });
    await details.getByRole("button", { name: "Download file", exact: true }).click();
    popup = await opened;
    const response = await delivered;
    assert.equal(response.status(), 401);
    assert.equal(response.request().method(), "POST");
    assert.equal(new URL(response.url()).search, "");
    assert.equal(response.headers()["content-disposition"], undefined);
    await popup.getByRole("heading", { name: "Download could not start", exact: true }).waitFor();
    assert.equal((await popup.locator("body").innerText()).includes("invalid-test-authorization"), false);
    assert.equal(await description.inputValue(), draft);
    assert.equal(await details.getByRole("button", { name: "Download file", exact: true }).isEnabled(), true);
  } finally {
    await page.unroute(issuancePath);
    if (popup) await popup.close();
    await description.fill(original);
  }
}
