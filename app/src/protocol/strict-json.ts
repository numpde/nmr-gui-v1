export class DuplicateJsonObjectNameError extends SyntaxError {}

export type StrictJsonParseResult =
  | { ok: true; value: unknown }
  | { ok: false };

/** Parse JSON without accepting the ambiguous last-name-wins object behavior. */
export function parseJsonWithUniqueObjectNames(text: string): unknown {
  const value: unknown = JSON.parse(text);
  inspectObjectNames(text);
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

type ContainerFrame =
  | { kind: "array"; expect: "value-or-end" | "comma-or-end" }
  | {
      kind: "object";
      expect: "name-or-end" | "colon" | "value" | "comma-or-end";
      names: Set<string>;
    };

function inspectObjectNames(text: string): void {
  const cursor: Cursor = { index: 0 };
  // Native JSON parsing already proves the grammar. This second pass uses an
  // explicit stack so untrusted nesting cannot consume the JavaScript stack.
  const containers: ContainerFrame[] = [];
  scanValue(text, cursor, containers);

  while (containers.length > 0) {
    skipWhitespace(text, cursor);
    const container = containers.at(-1)!;
    if (container.kind === "array") {
      if (container.expect === "value-or-end") {
        if (text[cursor.index] === "]") {
          cursor.index += 1;
          containers.pop();
        } else {
          container.expect = "comma-or-end";
          scanValue(text, cursor, containers);
        }
      } else if (text[cursor.index] === ",") {
        cursor.index += 1;
        container.expect = "value-or-end";
      } else {
        cursor.index += 1;
        containers.pop();
      }
      continue;
    }

    if (container.expect === "name-or-end") {
      if (text[cursor.index] === "}") {
        cursor.index += 1;
        containers.pop();
        continue;
      }
      const start = cursor.index;
      scanString(text, cursor);
      const name: string = JSON.parse(text.slice(start, cursor.index));
      if (container.names.has(name)) throw new DuplicateJsonObjectNameError();
      container.names.add(name);
      container.expect = "colon";
    } else if (container.expect === "colon") {
      cursor.index += 1;
      container.expect = "value";
    } else if (container.expect === "value") {
      container.expect = "comma-or-end";
      scanValue(text, cursor, containers);
    } else if (text[cursor.index] === ",") {
      cursor.index += 1;
      container.expect = "name-or-end";
    } else {
      cursor.index += 1;
      containers.pop();
    }
  }
}

function scanValue(
  text: string,
  cursor: Cursor,
  containers: ContainerFrame[]
): void {
  skipWhitespace(text, cursor);
  if (text[cursor.index] === "{") {
    cursor.index += 1;
    containers.push({ kind: "object", expect: "name-or-end", names: new Set() });
  } else if (text[cursor.index] === "[") {
    cursor.index += 1;
    containers.push({ kind: "array", expect: "value-or-end" });
  } else if (text[cursor.index] === '"') {
    scanString(text, cursor);
  } else {
    while (!isValueDelimiter(text[cursor.index])) cursor.index += 1;
  }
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
