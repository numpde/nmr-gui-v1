import assert from "node:assert/strict";
import { observeWorkspaceMutations, restoreUploadWorkspace } from "./signed-upload-workflow.mjs";

export async function qualifyConcurrentDescriptions({ page, origin, credentialText, jobRef, uploadRef, jobDescription, uploadDescription }) {
  const other = await page.context().newPage();
  other.setDefaultTimeout(10_000);
  const mutations = observeWorkspaceMutations(page.context(), origin);
  try {
    await other.goto(origin);
    await restoreUploadWorkspace(other, origin, credentialText);
    await other.getByRole("button", { name: `Show Upload ${uploadRef}`, exact: true }).locator("..").click();
    await other.getByRole("button", { name: `Select ${jobDescription}`, exact: true }).locator("..").click();
    const editors = [
      { subject: "Job", region: "Job details", field: "Job description", refresh: "Refresh job details",
        path: `/v1/jobs/${jobRef}`, saved: `${jobDescription} — saved in another tab`,
        read: async () => (await page.evaluate(ref => window.uploadProof.readJob(ref), jobRef)).job.description },
      { subject: "Upload", region: "Upload details", field: "Upload description", refresh: "Refresh Upload details",
        path: `/v1/uploads/${uploadRef}`, saved: `${uploadDescription} — saved in another tab`,
        read: async () => (await page.evaluate(ref => window.uploadProof.readMetadata(ref), uploadRef)).description }
    ];
    for (const editor of editors) await qualifyDescription({ page, other, origin, editor });
    assert.deepEqual(mutations.map(({ method, path, body }) => ({ method, path, body: JSON.parse(body) })),
      editors.map(editor => ({ method: "PATCH", path: editor.path, body: { description: editor.saved } })));
    assert.ok(mutations.every(({ request }) => request.frame().page() === other),
      "Refreshing and resetting the first tab must not publish its draft.");
  } finally { await other.close(); }
}

async function qualifyDescription({ page, other, origin, editor }) {
  const local = page.getByRole("region", { name: editor.region, exact: true });
  const remote = other.getByRole("region", { name: editor.region, exact: true });
  const localField = local.getByLabel(editor.field, { exact: true });
  const draft = `${editor.subject} description — unsaved in the first tab`;
  await localField.fill(draft);
  await remote.getByLabel(editor.field, { exact: true }).fill(editor.saved);
  const pending = other.waitForResponse(response => response.request().method() === "PATCH" && response.url() === `${origin}${editor.path}`);
  await remote.getByRole("button", { name: "Save description", exact: true }).click();
  assert.equal((await pending).status(), 200);
  await remote.getByRole("button", { name: "Save description", exact: true }).and(other.locator(":disabled")).waitFor();
  await other.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
  assert.equal(await editor.read(), editor.saved);
  await local.getByRole("button", { name: editor.refresh, exact: true }).click();
  const warning = local.getByText(`Current saved description: ${editor.saved}. Saving will replace the saved description.`, { exact: true });
  await warning.waitFor();
  assert.equal(await localField.inputValue(), draft);
  await local.getByRole("button", { name: "Reset to saved description", exact: true }).click();
  assert.equal(await localField.inputValue(), editor.saved);
  await warning.waitFor({ state: "detached" });
  await page.locator('button[aria-busy="true"]').first().waitFor({ state: "detached" });
  assert.equal(await editor.read(), editor.saved);
}
