import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function qualifyResultContent(page, execution, { text, schemaId }) {
  const formatted = page.getByRole("tabpanel", { name: "Formatted JSON" });
  await formatted.waitFor();
  assert.deepEqual(JSON.parse(await formatted.textContent()), JSON.parse(text));
  await page.getByRole("tab", { name: "Text", exact: true }).click();
  const original = page.getByRole("tabpanel", { name: "Text" });
  await original.waitFor();
  assert.equal(await original.textContent(), text);
  await qualifyResultDownload(page, execution, schemaId);
  await qualifyResultMolecules(page);
}

async function qualifyResultDownload(page, execution, schemaId) {
  const link = page.getByRole("link", { name: "Download result bytes" });
  await link.waitFor();
  const filename = await link.getAttribute("download");
  assert.match(filename, /^[A-Za-z0-9._-]+\.bin$/u);
  assert.ok(filename.includes(execution.analysisResultRef.replaceAll(":", "-")));
  assert.ok(filename.includes(schemaId));
  const pending = page.waitForEvent("download");
  await link.click();
  const download = await pending;
  assert.equal(await download.failure(), null);
  assert.equal(download.suggestedFilename(), filename);
  const path = await download.path();
  assert.ok(path, "The browser must complete the result download.");
  assert.deepEqual(await readFile(path), execution.resultBytes);
}

async function qualifyResultMolecules(page) {
  const molecules = page.getByRole("region", { name: "Molecule browser" });
  await molecules.getByText("3 distinct molecules shown", { exact: true }).waitFor();
  const candidate = smiles => molecules.getByText(smiles, { exact: true }).first().locator("xpath=ancestor::button[1]");
  const ethanol = candidate("CCO");
  const stereo = candidate("C[C@H](O)C(=O)O");
  await ethanol.waitFor();
  await stereo.waitFor();
  await candidate("c1ccccc1").waitFor();
  await ethanol.click();
  await molecules.getByRole("img", { name: "Structure preview" }).waitFor();
  await molecules.getByLabel("Molecular formula C2H6O").waitFor();
  await stereo.click();
  await stereo.and(page.locator('[aria-pressed="true"]')).waitFor();
  assert.equal(await ethanol.getAttribute("aria-pressed"), "false");
}
