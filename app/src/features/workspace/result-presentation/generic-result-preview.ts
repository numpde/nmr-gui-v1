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

/** Prepare bounded syntax views without assigning meaning to provider bytes. */
export function prepareResultPreview(bytes: Uint8Array): PreparedResultPreview {
  let decoded: string;
  try {
    // Preserve an initial BOM as text evidence instead of silently removing it.
    decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes
    );
  } catch {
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

/** Format validated JSON without reparsing its value-bearing tokens. */
function formatJsonWhitespace(source: string): BoundedResultText {
  const output = boundedTextBuilder();
  let depth = 0;
  let index = 0;

  while (index < source.length && !output.truncated()) {
    const character = source[index]!;
    if (isJsonWhitespace(character)) {
      index += 1;
      continue;
    }
    if (character === '"') {
      const start = index;
      index += 1;
      while (index < source.length) {
        if (source[index] === "\\") {
          index += 2;
        } else if (source[index] === '"') {
          index += 1;
          break;
        } else {
          index += 1;
        }
      }
      output.appendSource(source, start, index);
      continue;
    }
    if (character === "{" || character === "[") {
      output.append(character);
      const closing = character === "{" ? "}" : "]";
      if (nextNonWhitespace(source, index + 1) !== closing) {
        depth += 1;
        output.append("\n");
        output.appendSpaces(depth * 2);
      }
      index += 1;
      continue;
    }
    if (character === "}" || character === "]") {
      const opening = character === "}" ? "{" : "[";
      if (previousNonWhitespace(source, index - 1) !== opening) {
        depth -= 1;
        output.append("\n");
        output.appendSpaces(depth * 2);
      }
      output.append(character);
      index += 1;
      continue;
    }
    if (character === ",") {
      output.append(",\n");
      output.appendSpaces(depth * 2);
      index += 1;
      continue;
    }
    if (character === ":") {
      output.append(": ");
      index += 1;
      continue;
    }
    const start = index;
    while (
      index < source.length &&
      !isJsonWhitespace(source[index]) &&
      !"{}[],:".includes(source[index]!)
    ) {
      index += 1;
    }
    output.appendSource(source, start, index);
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
    appendSpaces(count: number): void {
      const available = RESULT_PREVIEW_CODE_UNIT_BUDGET - text.length;
      if (count > available) {
        wasTruncated = true;
        return;
      }
      text += " ".repeat(count);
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

function nextNonWhitespace(source: string, start: number): string | undefined {
  let index = start;
  while (isJsonWhitespace(source[index])) index += 1;
  return source[index];
}

function previousNonWhitespace(
  source: string,
  start: number
): string | undefined {
  let index = start;
  while (isJsonWhitespace(source[index])) index -= 1;
  return source[index];
}

function isJsonWhitespace(value: string | undefined): boolean {
  return value === " " || value === "\t" || value === "\n" || value === "\r";
}
