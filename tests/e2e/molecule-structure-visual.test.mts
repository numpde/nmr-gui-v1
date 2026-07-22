import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { PNG } from "pngjs";
import { chromium, firefox, webkit, type Page } from "playwright";

import {
  normalizedMeanAbsoluteError,
  normalizedRmse
} from "../image-difference.ts";
import depictionCases from "./fixtures/molecule-structure/cases.json" with {
  type: "json"
};

const webUrl = process.env.DEPICTION_WEB_URL;
if (webUrl === undefined) throw new Error("DEPICTION_WEB_URL is required");

const updateReferences =
  process.env.UPDATE_MOLECULE_BROWSER_REFERENCES === "1";
const devUrl = process.env.DEPICTION_DEV_URL;
if (!updateReferences && devUrl === undefined) {
  throw new Error("DEPICTION_DEV_URL is required when comparing runtimes");
}

const references = fileURLToPath(new URL(
  "./fixtures/molecule-structure/references/",
  import.meta.url
));
const widths = [30, 60, 120, 240, 480, 960] as const;
const referenceThresholds = [
  ["normalized mean absolute error", normalizedMeanAbsoluteError, 0.008],
  ["normalized RMSE", normalizedRmse, 0.01]
] as const;
const requiredLabelText = {
  "boron-regression": "B",
  "positive-formal-charge": "⁺"
} satisfies Partial<Record<keyof typeof depictionCases, string>>;
const pageOptions = {
  deviceScaleFactor: 1,
  viewport: { width: 1200, height: 800 }
} as const;

if (updateReferences) {
  test("chromium writes browser reference candidates", {
    timeout: 60_000
  }, async (t) => {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage(pageOptions);
      for (const [caseId, smiles] of Object.entries(depictionCases)) {
        await t.test(caseId, async () => {
          const depiction = await captureDepiction(
            page,
            webUrl,
            "web",
            caseId,
            smiles
          );
          const withoutLabels = await captureLabelCounterexample(
            page,
            caseId,
            depiction.image
          );
          await assertApprovedThresholdRejectsLabelLoss(
            page,
            caseId,
            depiction.screenshotBytes,
            withoutLabels
          );
          for (const width of widths) {
            writeFileSync(
              path.join(references, caseId, `${width}.png`),
              await resizePng(page, depiction.screenshotBytes, width)
            );
          }
        });
      }
    } finally {
      await browser.close();
    }
  });
} else {
  for (const [browserName, browserType] of Object.entries({
    chromium,
    firefox,
    webkit
  })) {
    test(`${browserName} renders dev and web identically`, {
      timeout: 60_000
    }, async (t) => {
      const browser = await browserType.launch();
      try {
        const devPage = await browser.newPage(pageOptions);
        const webPage = await browser.newPage(pageOptions);
        for (const [caseId, smiles] of Object.entries(depictionCases)) {
          await t.test(caseId, async (t) => {
            const dev = await captureDepiction(
              devPage,
              devUrl!,
              "dev",
              caseId,
              smiles
            );
            const web = await captureDepiction(
              webPage,
              webUrl,
              "web",
              caseId,
              smiles
            );
            assert.deepEqual(
              [dev.image.width, dev.image.height],
              [web.image.width, web.image.height],
              `${caseId} dev and web dimensions`
            );
            assert.equal(
              Buffer.compare(dev.image.data, web.image.data),
              0,
              `${caseId} dev and web pixels differ in ${browserName}`
            );

            const withoutLabels = await captureLabelCounterexample(
              webPage,
              caseId,
              web.image
            );

            if (browserName === "chromium") {
              await assertApprovedThresholdRejectsLabelLoss(
                webPage,
                caseId,
                web.screenshotBytes,
                withoutLabels
              );
              for (const width of widths) {
                await t.test(`web matches approved at ${width}px`, async () => {
                  await assertMatchesReference(
                    webPage,
                    caseId,
                    web.screenshotBytes,
                    width
                  );
                });
              }
            }
          });
        }
      } finally {
        await browser.close();
      }
    });
  }
}

async function captureDepiction(
  page: Page,
  baseUrl: string,
  expectedTopology: "dev" | "web",
  caseId: string,
  smiles: string
) {
  const url = new URL(baseUrl);
  url.searchParams.set("smiles", smiles);
  const response = await page.goto(url.href);
  assert.equal(response?.status(), 200);
  assert.equal(
    response?.headers()["x-nmr-gui-topology"],
    expectedTopology,
    `${caseId} must be served by the ${expectedTopology} boundary`
  );

  const graphic = page.locator(
    ".molecule-depiction-graphic > svg[aria-busy=false]"
  );
  await graphic.waitFor({ state: "visible" });
  const screenshotBytes = await graphic.screenshot({ type: "png" });
  const image = PNG.sync.read(screenshotBytes);
  assert.ok(
    image.width >= widths.at(-1)!,
    `${caseId} render is only ${image.width}px wide`
  );

  return { image, screenshotBytes };
}

async function captureLabelCounterexample(
  page: Page,
  caseId: string,
  withLabels: PNG
) {
  const graphic = page.locator(
    ".molecule-depiction-graphic > svg[aria-busy=false]"
  );
  const labels = graphic.locator(".element");
  const definingText = requiredLabelText[
    caseId as keyof typeof requiredLabelText
  ];
  if (definingText !== undefined) {
    const removedGlyphCount = await labels.evaluateAll(
      (elements, requiredText) => {
        let count = 0;
        for (const element of elements) {
          const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT
          );
          while (walker.nextNode() !== null) {
            const textNode = walker.currentNode as Text;
            if (!textNode.data.includes(requiredText)) continue;
            count += textNode.data.split(requiredText).length - 1;
            textNode.data = textNode.data.replaceAll(requiredText, "");
          }
        }
        return count;
      },
      definingText
    );
    assert.ok(removedGlyphCount > 0, `${caseId} must depict ${definingText}`);
    const withoutDefiningGlyph = PNG.sync.read(
      await graphic.screenshot({ type: "png" })
    );
    assert.deepEqual(
      [withLabels.width, withLabels.height],
      [withoutDefiningGlyph.width, withoutDefiningGlyph.height],
      `${caseId} ${definingText} removal changed dimensions`
    );
    assert.notEqual(
      Buffer.compare(withLabels.data, withoutDefiningGlyph.data),
      0,
      `${caseId} ${definingText} must affect rendered pixels`
    );
  }

  const removedLabelCount = await labels.evaluateAll((elements) => {
    for (const element of elements) element.remove();
    return elements.length;
  });
  assert.ok(removedLabelCount > 0, `${caseId} must depict atom labels`);
  const withoutLabelsBytes = await graphic.screenshot({ type: "png" });
  const withoutLabels = PNG.sync.read(withoutLabelsBytes);
  assert.deepEqual(
    [withLabels.width, withLabels.height],
    [withoutLabels.width, withoutLabels.height],
    `${caseId} label removal changed dimensions`
  );
  assert.notEqual(
    Buffer.compare(withLabels.data, withoutLabels.data),
    0,
    `${caseId} atom labels must affect rendered pixels`
  );
  return withoutLabelsBytes;
}

async function assertApprovedThresholdRejectsLabelLoss(
  page: Page,
  caseId: string,
  screenshotBytes: Buffer,
  withoutLabelsBytes: Buffer
) {
  const width = widths.at(-1)!;
  const withLabels = PNG.sync.read(
    await resizePng(page, screenshotBytes, width)
  );
  const labelFree = PNG.sync.read(
    await resizePng(page, withoutLabelsBytes, width)
  );
  assert.ok(
    referenceThresholds.some(([, measure, maximum]) =>
      measure(withLabels.data, labelFree.data) > maximum
    ),
    `${caseId} thresholds must reject a depiction without atom labels`
  );
}

async function assertMatchesReference(
  page: Page,
  caseId: string,
  screenshotBytes: Buffer,
  width: number
) {
  const actual = PNG.sync.read(
    await resizePng(page, screenshotBytes, width)
  );
  const expected = PNG.sync.read(readFileSync(
    path.join(references, caseId, `${width}.png`)
  ));
  assert.deepEqual(
    [actual.width, actual.height],
    [expected.width, expected.height],
    `${caseId} at ${width}px dimensions`
  );
  for (const [name, measure, maximum] of referenceThresholds) {
    const score = measure(expected.data, actual.data);
    assert.ok(
      score <= maximum,
      `${caseId} at ${width}px ${name} ${score} exceeds ${maximum}`
    );
  }
}

async function resizePng(page: Page, screenshotBytes: Buffer, width: number) {
  const encoded = await page.evaluate(async ({ base64, width }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.round(width * image.height / image.width);
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("Canvas 2D is unavailable");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
  }, { base64: screenshotBytes.toString("base64"), width });
  return Buffer.from(encoded, "base64");
}
