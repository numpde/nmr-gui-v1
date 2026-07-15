export class DuplicateJsonObjectNameError extends SyntaxError {}

export type StrictJsonParseResult =
  | { ok: true; value: unknown }
  | { ok: false };

/** Parse JSON without accepting the ambiguous last-name-wins object behavior. */
export function parseJsonWithUniqueObjectNames(text: string): unknown {
  const value: unknown = JSON.parse(text);
  inspectValue(text, { index: 0 });
  return value;
}

export function tryParseJsonWithUniqueObjectNames(
  text: string
): StrictJsonParseResult {
  try {
    return { ok: true, value: parseJsonWithUniqueObjectNames(text) };
  } catch (error) {
    if (error instanceof SyntaxError) return { ok: false };
    throw error;
  }
}

type Cursor = { index: number };

function inspectValue(text: string, cursor: Cursor): void {
  skipWhitespace(text, cursor);
  switch (text[cursor.index]) {
    case "{":
      inspectObject(text, cursor);
      return;
    case "[":
      inspectArray(text, cursor);
      return;
    case '"':
      scanString(text, cursor);
      return;
    default:
      while (!isValueDelimiter(text[cursor.index])) cursor.index += 1;
  }
}

function inspectObject(text: string, cursor: Cursor): void {
  cursor.index += 1;
  skipWhitespace(text, cursor);
  const names = new Set<string>();
  while (text[cursor.index] !== "}") {
    const start = cursor.index;
    scanString(text, cursor);
    const name: string = JSON.parse(text.slice(start, cursor.index));
    if (names.has(name)) throw new DuplicateJsonObjectNameError();
    names.add(name);
    skipWhitespace(text, cursor);
    cursor.index += 1;
    inspectValue(text, cursor);
    skipWhitespace(text, cursor);
    if (text[cursor.index] === ",") {
      cursor.index += 1;
      skipWhitespace(text, cursor);
    }
  }
  cursor.index += 1;
}

function inspectArray(text: string, cursor: Cursor): void {
  cursor.index += 1;
  skipWhitespace(text, cursor);
  while (text[cursor.index] !== "]") {
    inspectValue(text, cursor);
    skipWhitespace(text, cursor);
    if (text[cursor.index] === ",") {
      cursor.index += 1;
      skipWhitespace(text, cursor);
    }
  }
  cursor.index += 1;
}

function scanString(text: string, cursor: Cursor): void {
  cursor.index += 1;
  while (text[cursor.index] !== '"') {
    cursor.index += text[cursor.index] === "\\" ? 2 : 1;
  }
  cursor.index += 1;
}

function skipWhitespace(text: string, cursor: Cursor): void {
  while (/\s/.test(text[cursor.index] ?? "")) cursor.index += 1;
}

function isValueDelimiter(character: string | undefined): boolean {
  return character === undefined || /[\s,}\]]/.test(character);
}
