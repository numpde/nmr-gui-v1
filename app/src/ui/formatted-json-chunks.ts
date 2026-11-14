/** Yield indented JSON without changing value-bearing tokens. The caller validates the source. */
export function* formattedJsonChunks(source: string): Generator<string> {
  let depth = 0;
  let index = 0;

  while (index < source.length) {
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
      yield source.slice(start, index);
      continue;
    }
    if (character === "{" || character === "[") {
      yield character;
      const closing = character === "{" ? "}" : "]";
      if (nextNonWhitespace(source, index + 1) !== closing) {
        depth += 1;
        yield "\n";
        yield " ".repeat(depth * 2);
      }
      index += 1;
      continue;
    }
    if (character === "}" || character === "]") {
      const opening = character === "}" ? "{" : "[";
      if (previousNonWhitespace(source, index - 1) !== opening) {
        depth -= 1;
        yield "\n";
        yield " ".repeat(depth * 2);
      }
      yield character;
      index += 1;
      continue;
    }
    if (character === ",") {
      yield ",\n";
      yield " ".repeat(depth * 2);
      index += 1;
      continue;
    }
    if (character === ":") {
      yield ": ";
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
    yield source.slice(start, index);
  }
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
