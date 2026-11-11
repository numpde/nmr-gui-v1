export type IdentifierFit =
  | { kind: "full" }
  | { kind: "wrapped" }
  | { kind: "abbreviated"; leadingEnd: number; trailingStart: number };

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export const IDENTIFIER_ELLIPSIS = "…";

function largestFit(first: number, last: number, fits: (length: number) => boolean): number {
  let accepted = first - 1;
  while (first <= last) {
    const middle = Math.floor((first + last) / 2);
    if (fits(middle)) {
      accepted = middle;
      first = middle + 1;
    } else {
      last = middle - 1;
    }
  }
  return accepted;
}

/** Measures whole candidates; a preview never splits a grapheme or clips a glyph. */
export function fitIdentifier(value: string, width: number, measure: (text: string) => number): IdentifierFit {
  if (measure(value) <= width) return { kind: "full" };
  const boundaries = Array.from(graphemes.segment(value), ({ index }) => index);
  boundaries.push(value.length);
  const count = boundaries.length - 1;
  if (count < 3) return { kind: "wrapped" };

  const leading = (length: number) => value.slice(0, boundaries[length]);
  const trailing = (length: number) => value.slice(boundaries[count - length]);
  const candidate = (start: number, end: number) => leading(start) + IDENTIFIER_ELLIPSIS + trailing(end);
  if (measure(candidate(1, 1)) > width) return { kind: "wrapped" };

  const half = (width - measure(IDENTIFIER_ELLIPSIS)) / 2;
  let start = Math.max(1, largestFit(1, count - 2, length => measure(leading(length)) <= half));
  const end = largestFit(1, count - start - 1, length => measure(candidate(start, length)) <= width);
  if (end < 1) return { kind: "wrapped" };
  // Spend space left by an indivisible suffix glyph on the beginning.
  start = largestFit(start, count - end - 1, length => measure(candidate(length, end)) <= width);
  if (start < 1 || measure(candidate(start, end)) > width) return { kind: "wrapped" };
  return { kind: "abbreviated", leadingEnd: boundaries[start]!, trailingStart: boundaries[count - end]! };
}
