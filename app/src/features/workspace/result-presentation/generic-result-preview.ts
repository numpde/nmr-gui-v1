import { formattedJsonChunks } from "../../../ui/formatted-json-chunks";
import { tryParseJsonWithUniqueObjectNames } from "../../../protocol/strict-json";

export const RESULT_PREVIEW_CODE_UNIT_BUDGET = 65_536;

export type ResultPreviewKind = "original-text" | "formatted-json";

export type BoundedResultText = Readonly<{
  text: string;
  truncated: boolean;
}>;

export type PreparedResultPreview =
  | Readonly<{ kind: "non-text" }>
  | Readonly<{
      kind: "text";
      originalText: BoundedResultText;
    }>
  | Readonly<{
      kind: "json";
      originalText: BoundedResultText;
      formattedJson: BoundedResultText;
    }>;

/** Prepare bounded syntax views without assigning meaning to provider text. */
export function prepareResultPreview(
  decoded: string | undefined
): PreparedResultPreview {
  if (decoded === undefined) {
    return Object.freeze({ kind: "non-text" });
  }

  const originalText = boundedSafeText(decoded);
  if (!tryParseJsonWithUniqueObjectNames(decoded).ok) {
    return Object.freeze({ kind: "text", originalText });
  }

  return Object.freeze({
    kind: "json",
    originalText,
    formattedJson: formatJsonWhitespace(decoded)
  });
}

/** Keep formatting incremental so deeply nested JSON cannot expand beyond the preview budget. */
function formatJsonWhitespace(source: string): BoundedResultText {
  const output = boundedTextBuilder();
  for (const chunk of formattedJsonChunks(source)) {
    output.appendSource(chunk, 0, chunk.length);
    if (output.truncated()) break;
  }
  return output.value();
}

function boundedSafeText(source: string): BoundedResultText {
  const output = boundedTextBuilder();
  output.appendSource(source, 0, source.length);
  return output.value();
}

function boundedTextBuilder() {
  let text = "";
  let wasTruncated = false;

  function append(value: string): void {
    if (wasTruncated || value.length === 0) return;
    if (text.length + value.length > RESULT_PREVIEW_CODE_UNIT_BUDGET) {
      wasTruncated = true;
      return;
    }
    text += value;
  }

  return {
    append,
    appendSource(source: string, start: number, end: number): void {
      for (const character of source.slice(start, end)) {
        append(displayCharacter(character));
        if (wasTruncated) return;
      }
    },
    truncated: () => wasTruncated,
    value: (): BoundedResultText => Object.freeze({ text, truncated: wasTruncated })
  };
}

function displayCharacter(character: string): string {
  if (character === "\n" || character === "\t") return character;
  const codePoint = character.codePointAt(0)!;
  const nonPrintingFormatControl =
    /\p{Cf}/u.test(character) && codePoint !== 0x200c && codePoint !== 0x200d;
  if (
    /[\p{Cc}\p{Zl}\p{Zp}]/u.test(character) ||
    nonPrintingFormatControl
  ) {
    return `\\u{${codePoint.toString(16).toUpperCase().padStart(4, "0")}}`;
  }
  return character;
}
