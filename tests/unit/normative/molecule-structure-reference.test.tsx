// @vitest-environment jsdom
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Resvg } from "@resvg/resvg-js";
import { cleanup, render, waitFor } from "@testing-library/react";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MoleculeStructure } from "../../../src/features/workspace/result-presentation/MoleculeStructure";
import { SMILES_DEPICTION_FONT } from "../../../src/features/workspace/result-presentation/smiles-depiction-font";
import {
  normalizedMeanAbsoluteError,
  normalizedRmse
} from "../helpers/image-difference";

vi.mock(
  "../../../src/features/workspace/result-presentation/smiles-depiction-font",
  async (importOriginal) => ({
    ...await importOriginal<typeof import(
      "../../../src/features/workspace/result-presentation/smiles-depiction-font"
    )>(),
    loadSmilesDepictionFont: vi.fn(async () => {})
  })
);

const FIXTURE_ROOT = path.resolve(
  "tests/unit/fixtures/molecule-structure"
);
const REFERENCE_FONT = path.resolve(
  `.${SMILES_DEPICTION_FONT.browserUrl}`
);
const UPDATE_FIXTURES = process.env.UPDATE_MOLECULE_FIXTURES === "1";
const REFERENCE_OPERATION = UPDATE_FIXTURES
  ? {
      suite: "MoleculeStructure candidate fixture generation",
      verb: "writes candidate"
    }
  : {
      suite: "MoleculeStructure checked-in fixture comparison",
      verb: "matches checked-in"
    };
const IMAGE_DIFFERENCE_LIMITS = [
  {
    maximum: 0.008,
    measure: normalizedMeanAbsoluteError,
    name: "normalized mean absolute error"
  },
  {
    maximum: 0.01,
    measure: normalizedRmse,
    name: "normalized RMSE"
  }
] as const;
const REFERENCE_WIDTHS = [30, 60, 120, 240, 480, 960] as const;

const CASES: readonly Readonly<{
  id: string;
  requiredSvgText?: string;
  smiles: string;
}>[] = [
  {
    id: "boron-regression",
    requiredSvgText: "B",
    smiles: "CC1(C)OB(c2ccc3c2cccc3)OC1(C)C(Nc1ccccc1C=O)=O"
  },
  {
    id: "stereochemical-center",
    smiles: "N[C@@H](C)C(=O)O"
  },
  {
    id: "positive-formal-charge",
    requiredSvgText: "⁺",
    smiles: "C[N+](C)(C)C"
  }
];

beforeEach(() => {
  // jsdom has no text-measurement canvas, so references capture the renderer's
  // deterministic fallback geometry.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(cleanup);

describe(REFERENCE_OPERATION.suite, () => {
  for (const fixture of CASES) {
    for (const referenceWidth of REFERENCE_WIDTHS) {
      it(`${REFERENCE_OPERATION.verb} ${fixture.id} at ${referenceWidth}px`, async () => {
        const { container } = render(
          <MoleculeStructure smiles={fixture.smiles} />
        );
        const depiction = container.querySelector("svg[role=img]");
        expect(depiction).toBeInstanceOf(SVGSVGElement);
        await waitFor(() => {
          expect(depiction?.getAttribute("aria-busy")).toBe("false");
        });
        expect(depiction?.childElementCount).toBeGreaterThan(0);
        expect(depiction?.querySelector(".element")?.textContent?.length)
          .toBeGreaterThan(0);
        if (fixture.requiredSvgText !== undefined) {
          expect(depiction?.textContent).toContain(fixture.requiredSvgText);
        }

        const [, , viewBoxWidth, viewBoxHeight] = depiction!
          .getAttribute("viewBox")!
          .trim()
          .split(/\s+/)
          .map(Number);
        const referenceHeight = Math.round(
          referenceWidth * viewBoxHeight! / viewBoxWidth!
        );
        const standalone = depiction!.cloneNode(true) as SVGSVGElement;
        standalone.setAttribute("width", String(referenceWidth));
        standalone.setAttribute("height", String(referenceHeight));
        const image = renderReference(standalone);
        expect([image.width, image.height]).toEqual([
          referenceWidth,
          referenceHeight
        ]);
        const withoutLabels = standalone.cloneNode(true) as SVGSVGElement;
        for (const label of withoutLabels.querySelectorAll(".element")) {
          label.remove();
        }
        const withoutLabelPixels = renderReference(withoutLabels).pixels;
        expect(
          IMAGE_DIFFERENCE_LIMITS.some((limit) =>
            limit.measure(image.pixels, withoutLabelPixels) > limit.maximum
          ),
          `${fixture.id} at ${referenceWidth}px: removing labels must fail image comparison`
        ).toBe(true);
        const fixturePath = path.join(
          FIXTURE_ROOT,
          fixture.id,
          `${referenceWidth}.png`
        );
        if (UPDATE_FIXTURES) {
          writeFileSync(fixturePath, image.asPng());
          return;
        }

        const expected = PNG.sync.read(readFileSync(fixturePath));
        expect([expected.width, expected.height]).toEqual([
          image.width,
          image.height
        ]);
        for (const limit of IMAGE_DIFFERENCE_LIMITS) {
          expect(
            limit.measure(expected.data, image.pixels),
            `${fixture.id} at ${referenceWidth}px: ${limit.name}`
          ).toBeLessThanOrEqual(limit.maximum);
        }
      });
    }
  }
});

function renderReference(svg: SVGSVGElement) {
  return new Resvg(
    new XMLSerializer().serializeToString(svg),
    {
      background: "white",
      font: {
        defaultFontFamily: "Inter",
        fontFiles: [REFERENCE_FONT],
        loadSystemFonts: false,
        sansSerifFamily: "Inter"
      }
    }
  ).render();
}
