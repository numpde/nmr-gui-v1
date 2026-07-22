// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadSmilesDepictionFont,
  SMILES_DEPICTION_FONT
} from "../../../src/features/workspace/result-presentation/smiles-depiction-font";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

describe("SMILES depiction font", () => {
  it("loads the owned face before registering it", async () => {
    const loadedFace = {} as FontFace;
    let finishLoading!: (face: FontFace) => void;
    const load = vi.fn(() => new Promise<FontFace>((resolve) => {
      finishLoading = resolve;
    }));
    const constructFontFace = vi.fn(() => ({ load }));
    const add = vi.fn();
    vi.stubGlobal("FontFace", constructFontFace);
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { add }
    });

    const loading = loadSmilesDepictionFont();
    let settled = false;
    void loading.then(() => {
      settled = true;
    });
    expect(constructFontFace).toHaveBeenCalledWith(
      SMILES_DEPICTION_FONT.face,
      expect.stringMatching(/^url\(.+\)$/),
      { style: "normal", weight: "400" }
    );
    expect(load).toHaveBeenCalledOnce();
    expect(add).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(settled).toBe(false);

    finishLoading(loadedFace);
    await loading;

    expect(settled).toBe(true);
    expect(add).toHaveBeenCalledWith(loadedFace);
  });
});
