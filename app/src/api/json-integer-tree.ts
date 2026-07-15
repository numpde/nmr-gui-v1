declare const JSON_INTEGER: unique symbol;
const sortArray = Array.prototype.sort;

type JsonInteger = number & {
  readonly [JSON_INTEGER]: "JsonInteger";
};

export type JsonIntegerTree =
  | null
  | boolean
  | JsonInteger
  | string
  | JsonIntegerTree[]
  | { [key: string]: JsonIntegerTree };

export function jsonInteger(value: number): JsonInteger {
  if (!Number.isSafeInteger(value)) {
    throw new Error("JSON integer tree numbers must be safe integers.");
  }
  return value as JsonInteger;
}

export function serializeJsonIntegerTreeInPropertyOrder(
  value: JsonIntegerTree
): string {
  return renderJsonIntegerTree(value, false);
}

export function serializeJsonIntegerTreeInCanonicalOrder(
  value: JsonIntegerTree
): string {
  return renderJsonIntegerTree(value, true);
}

function renderJsonIntegerTree(
  value: JsonIntegerTree,
  canonicalObjectOrder: boolean
): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) {
    let serialized = "[";
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) serialized += ",";
      serialized += renderJsonIntegerTree(value[index]!, canonicalObjectOrder);
    }
    return `${serialized}]`;
  }
  const keys = Object.keys(value);
  if (canonicalObjectOrder) {
    sortArray.call(keys, compareUnicodeCodePoints);
  }
  let serialized = "{";
  for (let index = 0; index < keys.length; index += 1) {
    if (index > 0) serialized += ",";
    const key = keys[index]!;
    serialized += `${JSON.stringify(key)}:${renderJsonIntegerTree(value[key]!, canonicalObjectOrder)}`;
  }
  return `${serialized}}`;
}

function compareUnicodeCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(
    left,
    (character) => character.codePointAt(0)!
  );
  const rightPoints = Array.from(
    right,
    (character) => character.codePointAt(0)!
  );
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    const difference = leftPoints[index]! - rightPoints[index]!;
    if (difference !== 0) return difference;
  }
  return leftPoints.length - rightPoints.length;
}
