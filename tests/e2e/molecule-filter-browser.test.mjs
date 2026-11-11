import assert from "node:assert/strict";
import test from "node:test";

import { chromium, firefox, webkit } from "playwright";

const urls = [
  ["development", process.env.DEPICTION_DEV_URL],
  ["production", process.env.DEPICTION_WEB_URL]
];
for (const [topology, url] of urls) {
  if (url === undefined) throw new Error(`Missing ${topology} depiction URL`);
}

const candidates = [
  "c1ccccc1",
  "C1=CC=CC=C1",
  "C[C@H](O)C(=O)O",
  "C[C@@H](O)C(=O)O",
  "N#CCCC"
];

for (const [browserName, browserType] of Object.entries({
  chromium,
  firefox,
  webkit
})) {
  test(`${browserName} runs molecular filtering in real Workers`, {
    timeout: 30_000
  }, async () => {
    const browser = await browserType.launch();
    try {
      for (const [topology, baseUrl] of urls) {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
        const url = new URL(baseUrl);
        url.searchParams.set("candidateText", JSON.stringify(
          candidates.map((smiles) => ({ smiles }))
        ));
        const response = await page.goto(url.href);
        assert.equal(response?.status(), 200, `${topology} fixture did not load`);

        const tools = page.getByRole("region", { name: "SMILES-like text" });
        const filter = tools.getByRole("searchbox", {
          name: "Filter by molecular formula or SMILES"
        });
        const benzeneGroup = tools.getByRole("listitem").filter({
          has: page.getByRole("button", { name: "1. c1ccccc1", exact: true })
        });
        const groupToggle = benzeneGroup.getByRole("button", {
          name: "Expand group of 2 molecules", exact: true
        });
        await groupToggle.waitFor({ state: "visible" });
        assert.equal(await groupToggle.getAttribute("title"), "Expand group of 2 molecules");
        await groupToggle.click();
        const collapseGroup = benzeneGroup.getByRole("button", {
          name: "Collapse group of 2 molecules", exact: true
        });
        assert.equal(await collapseGroup.getAttribute("title"), "Collapse group of 2 molecules");
        assert.equal(await collapseGroup.getAttribute("aria-expanded"), "true");
        await collapseGroup.click();
        assert.equal(await groupToggle.getAttribute("aria-expanded"), "false");
        assert.equal(await groupToggle.getAttribute("title"), "Expand group of 2 molecules");

        // Observe filtering independently of the default collapsed grouping.
        await tools.getByRole("combobox", { name: "Group candidates" })
          .selectOption("none");
        await filter.fill("C6H6");
        await assertCandidateVisibility(tools, [true, true, false, false, false]);
        assert.equal(await tools.getByText(/^Filtering by /).count(), 0);

        await filter.fill("c1ccccc1");
        await assertCandidateVisibility(tools, [true, true, false, false, false]);

        await filter.fill("C[C@H](O)C(=O)O");
        await assertCandidateVisibility(tools, [false, false, true, true, false]);
        await tools.getByRole("combobox", { name: "Group candidates" })
          .selectOption("stereo-identity");
        await assertCandidateVisibility(tools, [false, false, true, false, false]);
        assert.equal(await page.evaluate(() =>
          document.documentElement.scrollWidth <= window.innerWidth
        ), true, `${topology} filter introduced horizontal page overflow`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });
}

async function assertCandidateVisibility(tools, expected) {
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = tools.getByRole("button", {
      name: `${index + 1}. ${candidates[index]}`
    });
    if (expected[index]) {
      await candidate.waitFor({ state: "visible" });
    } else {
      await candidate.waitFor({ state: "detached" });
    }
  }
}
