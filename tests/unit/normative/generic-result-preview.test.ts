import { afterEach, describe, expect, it, vi } from "vitest";

import {
  prepareResultPreview,
  RESULT_PREVIEW_CODE_UNIT_BUDGET
} from "../../../src/features/workspace/result-presentation/generic-result-preview";
import { decodeUtf8ResultText } from "../../../src/features/workspace/result-presentation/result-text";

const bytes = (value: string) => new TextEncoder().encode(value);
const resultPreview = (value: Uint8Array) =>
  prepareResultPreview(decodeUtf8ResultText(value));

afterEach(() => vi.unstubAllGlobals());

describe("generic result preview", () => {
  it("offers original and lexeme-preserving formatted views for strict JSON", () => {
    const source =
      '{ "large": 9007199254740993, "number": -0.20e+03, "escape": "\\u0061" }\n';
    const preview = resultPreview(bytes(source));

    expect(preview.kind).toBe("json");
    if (preview.kind !== "json") throw new Error("Expected JSON preview.");
    expect(preview.originalText.text).toBe(source);
    expect(preview.formattedJson.text).toBe(
      '{\n  "large": 9007199254740993,\n  "number": -0.20e+03,\n  "escape": "\\u0061"\n}'
    );
  });

  it.each(["null", '"value"', "42", "false", "[]", "{}"]) (
    "offers both views for strict JSON scalar or container %s",
    (source) => {
      expect(resultPreview(bytes(source)).kind).toBe("json");
    }
  );

  it.each([
    '{"same":1,"same":2}',
    '{"unfinished":true'
  ])("keeps non-strict JSON-shaped UTF-8 as original text", (source) => {
    const preview = resultPreview(bytes(source));

    expect(preview.kind).toBe("text");
    if (preview.kind !== "text") throw new Error("Expected text preview.");
    expect(preview.originalText.text).toBe(source);
  });

  it("keeps a UTF-8 BOM out of JSON admission and makes it visible", () => {
    const preview = resultPreview(bytes("\uFEFF{\"value\":1}"));

    expect(preview.kind).toBe("text");
    if (preview.kind !== "text") throw new Error("Expected text preview.");
    expect(preview.originalText.text).toBe('\\u{FEFF}{"value":1}');
  });

  it("does not present invalid UTF-8 as text", () => {
    expect(resultPreview(new Uint8Array([0xff, 0x00, 0x61]))).toEqual({
      kind: "non-text"
    });
  });

  it("does not misclassify decoder infrastructure failure as non-text", () => {
    const NativeTextDecoder = TextDecoder;
    vi.stubGlobal("TextDecoder", class extends NativeTextDecoder {
      override decode(): string {
        throw new Error("test decoder failure");
      }
    });

    expect(() => decodeUtf8ResultText(bytes("text")))
      .toThrow("test decoder failure");
  });

  it("preserves Unicode while exposing non-printing direction controls", () => {
    const source = "left\tright\u202Ehidden\r\nnext 🧪";
    const preview = resultPreview(bytes(source));

    expect(preview.kind).toBe("text");
    if (preview.kind !== "text") throw new Error("Expected text preview.");
    expect(preview.originalText.text).toBe(
      "left\tright\\u{202E}hidden\\u{000D}\nnext 🧪"
    );
  });

  it("bounds original text without splitting a supplementary character", () => {
    const exact = resultPreview(
      bytes("a".repeat(RESULT_PREVIEW_CODE_UNIT_BUDGET))
    );
    const splitBoundary = resultPreview(
      bytes("a".repeat(RESULT_PREVIEW_CODE_UNIT_BUDGET - 1) + "🧪")
    );

    expect(exact.kind).toBe("text");
    expect(splitBoundary.kind).toBe("text");
    if (exact.kind !== "text" || splitBoundary.kind !== "text") {
      throw new Error("Expected text previews.");
    }
    expect(exact.originalText).toEqual({
      text: "a".repeat(RESULT_PREVIEW_CODE_UNIT_BUDGET),
      truncated: false
    });
    expect(splitBoundary.originalText.text).toHaveLength(
      RESULT_PREVIEW_CODE_UNIT_BUDGET - 1
    );
    expect(splitBoundary.originalText.text).not.toMatch(/[\uD800-\uDFFF]$/);
    expect(splitBoundary.originalText.truncated).toBe(true);
  });

  it("bounds formatted output while admitting the complete strict JSON input", () => {
    const depth = 1_000;
    const preview = resultPreview(
      bytes("[".repeat(depth) + "0" + "]".repeat(depth))
    );

    expect(preview.kind).toBe("json");
    if (preview.kind !== "json") throw new Error("Expected JSON preview.");
    expect(preview.formattedJson.text.length).toBeLessThanOrEqual(
      RESULT_PREVIEW_CODE_UNIT_BUDGET
    );
    expect(preview.formattedJson.truncated).toBe(true);
    expect(preview.originalText.truncated).toBe(false);
  });
});
