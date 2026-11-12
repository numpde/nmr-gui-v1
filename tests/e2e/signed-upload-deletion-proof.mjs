import assert from "node:assert/strict";
import { replaceSuccessResponse } from "./response-loss.mjs";

export async function qualifyUploadDeletion({ page, origin, jobRef, refs }) {
  const uploads = page.getByRole("region", { name: "Uploads", exact: true });
  const uploadDetails = page.getByRole("region", { name: "Upload details", exact: true });
  const notifications = page.getByRole("region", { name: "Notifications", exact: true });
  const card = ref => uploads.getByRole("article").filter({ has: page.getByLabel(ref, { exact: true }) });
  const selectUpload = async ref => {
    await uploads.getByRole("button", { name: `Show Upload ${ref}`, exact: true }).locator("..").click();
    await uploadDetails.getByRole("button", { name: "Delete Upload", exact: true }).waitFor();
  };
  const confirmDeletion = async () => {
    await uploadDetails.getByRole("button", { name: "Delete Upload", exact: true }).click();
    await uploadDetails.getByRole("button", { name: "Delete Upload?", exact: true }).click();
  };
  const deleteUpload = async ref => { await selectUpload(ref); await confirmDeletion(); };
  const deletionResponse = async (ref, status, action) => {
    const [response] = await Promise.all([
      page.waitForResponse(response => response.request().method() === "DELETE" &&
        response.url() === `${origin}/v1/uploads/${ref}`), action()
    ]);
    assert.equal(response.status(), status);
    return response;
  };

  await deletionResponse(refs[1], 409, () => deleteUpload(refs[1]));
  const refusal = notifications.getByText(`Upload ${refs[1]}: Upload deletion was rejected.`, { exact: false });
  await refusal.waitFor();
  assert.match(await refusal.innerText(), /did not delete the Upload because it is linked to an Open, Closed, or Cancelled Job/);
  assert.match(await refusal.innerText(), /Before retrying, remove its links/);
  assert.deepEqual((await page.evaluate(ref => window.uploadProof.readAttachments(ref), jobRef)).upload_refs, [refs[1]]);
  assert.equal((await page.evaluate(ref => window.uploadProof.readMetadata(ref), refs[1])).upload_ref, refs[1]);

  let deleteCount = 0;
  const count = request => {
    if (request.method() === "DELETE" && request.url() === `${origin}/v1/uploads/${refs[0]}`) deleteCount += 1;
  };
  page.on("request", count);
  try {
    await selectUpload(refs[0]);
    await replaceSuccessResponse(page, `${origin}/v1/uploads/${refs[0]}`, "DELETE", 204, confirmDeletion);
    const recovery = uploadDetails.getByRole("article").filter({ has: page.getByRole("button", { name: "Retry deletion", exact: true }) });
    await notifications.getByText(`Upload ${refs[0]}: Upload deletion is unconfirmed.`, { exact: false }).waitFor();
    await uploads.getByRole("button", { name: "Refresh uploads", exact: true }).click();
    await card(refs[0]).waitFor(); // Retained point-read metadata remains reachable; a list omission cannot prove deletion.
    await recovery.getByRole("button", { name: "Retry deletion", exact: true }).waitFor();
    assert.equal(deleteCount, 1, "Refreshing a missing Upload must not replay DELETE.");
    await deletionResponse(refs[0], 404, () => recovery.getByRole("button", { name: "Retry deletion", exact: true }).click());
    const missing = notifications.getByText(`Upload ${refs[0]}: We can’t confirm whether deletion succeeded: the item may already be deleted or unavailable. Stop retrying this deletion.`, { exact: false });
    await missing.waitFor();
    assert.match(await missing.innerText(), /The requested resource was not found or is not available to your account/);
    assert.equal(deleteCount, 2);
    assert.equal(await recovery.getByRole("button", { name: "Retry deletion", exact: true }).isDisabled(), true);
    assert.equal(await notifications.getByText(`Upload ${refs[0]}: Deleted.`, { exact: true }).count(), 0);
    await recovery.getByRole("button", { name: "Deletion recovery", exact: true }).click();
    await recovery.getByText("Forgetting recovery stops tracking this attempt. It does not undo deletion.", { exact: true }).waitFor();
    console.log("Lost Upload deletion screen:", await recovery.innerText());
    await recovery.getByRole("button", { name: "Forget recovery", exact: true }).click();
    await recovery.waitFor({ state: "detached" });
    assert.equal(deleteCount, 2, "Forgetting unavailable deletion recovery must not send another DELETE.");
  } finally { page.off("request", count); }

  const details = page.getByRole("region", { name: "Job details", exact: true });
  await details.getByRole("button", { name: "Edit upload selection", exact: true }).click();
  await uploads.getByRole("checkbox", { name: `Use ${refs[1]} for this Job`, exact: true }).uncheck();
  const [detached] = await Promise.all([
    page.waitForResponse(response => response.request().method() === "PUT" &&
      response.url() === `${origin}/v1/jobs/${jobRef}/uploads`),
    details.getByRole("button", { name: "Save upload selection", exact: true }).click()
  ]);
  assert.equal(detached.status(), 200);
  assert.deepEqual(detached.request().postDataJSON(), { upload_refs: [] });
  await details.getByText("No uploads selected.", { exact: true }).waitFor();
  assert.deepEqual((await page.evaluate(ref => window.uploadProof.readAttachments(ref), jobRef)).upload_refs, []);
  await deletionResponse(refs[1], 204, () => deleteUpload(refs[1]));
  await notifications.getByText(`Upload ${refs[1]}: Deleted.`, { exact: true }).waitFor();
  await card(refs[1]).waitFor({ state: "detached" });
}
