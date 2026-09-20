import assert from "node:assert/strict";

/** Holds a real file's close so cancellation can race completion without replacing the downloader. */
export async function qualifyUploadDownloadCancellation({ page, uploadRef }) {
  const details = page.getByRole("region", { name: "Upload details", exact: true });
  const notifications = page.getByRole("region", { name: "Notifications", exact: true });
  const controls = notifications.getByRole("button");
  while (await controls.count() > 0) await controls.first().click();
  await page.evaluate(() => {
    const picker = window.showSaveFilePicker;
    let release;
    const closing = new Promise(resolve => { release = resolve; });
    const proof = { started: false, release, picker };
    window.downloadCloseProof = proof;
    window.showSaveFilePicker = async options => {
      const handle = await picker(options);
      return { createWritable: async () => {
        const writer = (await handle.createWritable()).getWriter();
        return new WritableStream({
          write: chunk => writer.write(chunk),
          abort: reason => writer.abort(reason),
          close: async () => {
            proof.started = true;
            await closing;
            await writer.close();
          }
        });
      } };
    };
  });
  try {
    const download = details.getByRole("button", { name: "Download file", exact: true });
    await download.click();
    await page.waitForFunction(() => window.downloadCloseProof.started);
    await details.getByRole("button", { name: "Cancel download", exact: true }).click();
    await details.getByText("Stopping download", { exact: true }).waitFor();
    assert.equal(await download.isDisabled(), true);
    assert.equal(await details.getByRole("button", { name: "Dismiss download status", exact: true }).count(), 0);
    await page.evaluate(() => window.downloadCloseProof.release());
    await notifications.getByText(`Upload ${uploadRef}: File saved.`, { exact: true }).waitFor();
    assert.equal(await download.isEnabled(), true);
  } finally {
    await page.evaluate(() => {
      window.showSaveFilePicker = window.downloadCloseProof.picker;
      window.downloadCloseProof.release();
      delete window.downloadCloseProof;
    });
  }
}
