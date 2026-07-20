/**
 * Browser port of magnet.utils.smiles_like. It recognizes candidate spans in
 * mixed text; chemistry validity remains outside this regex boundary.
 */
const BRACKET_SYMBOL = String.raw`(?:#\d+|[A-Z][a-z]?|as|se|te|[bcnops]|\*)`;
const BRACKET_ATOM = String.raw`\[(?:\d+)?${BRACKET_SYMBOL}(?:@(?:@|TH\d+|AL\d+|SP\d+|TB\d+|OH\d+)?)?(?:H\d*)?(?:[+-]\d*|[+-]{2,})?(?::\d+)?\]`;
const ATOM = String.raw`(?:${BRACKET_ATOM}|Br|Cl|[BCNOPSFIbcnops])`;
const CONTROL = String.raw`(?:<-|->|%\d{2}|\d|[-=#$:/\\.@+()])`;
const TOKEN = String.raw`(?:${ATOM}|${CONTROL})`;
const STRUCTURAL_SIGNAL = String.raw`(?:${BRACKET_ATOM}|<-|->|%\d{2}|\d|[-=#$:/\\.@+()])`;
const TERMINAL = String.raw`(?:${ATOM}|%\d{2}|\d|\))`;

// Long plain atom chains are distinguishable from prose without punctuation.
// Short valid chains such as CO remain intentionally excluded as ambiguous.
const PLAIN_CHAIN = String.raw`(?=[A-Za-z]{10,}(?![A-Za-z0-9]))(?:Br|Cl|[BCNOPSFI])+`;
const SMILES_LIKE_SOURCE = String.raw`(?<![A-Za-z0-9_])(?<smiles>(?:(?=(?:${TOKEN})*${STRUCTURAL_SIGNAL})${ATOM}(?=(?:${TOKEN})*${ATOM}(?:${TOKEN})*${ATOM}(?:${TOKEN})*${ATOM})(?:${TOKEN})*${TERMINAL}|${PLAIN_CHAIN}))(?![A-Za-z0-9_])`;

export const MAX_LISTED_SMILES_CANDIDATES = 100;

export type SmilesLikeCandidates = Readonly<{
  values: readonly string[];
  truncated: boolean;
}>;

/** Find likely SMILES spans without claiming chemical validity. */
export function findSmilesLikeCandidates(
  text: string,
  limit = MAX_LISTED_SMILES_CANDIDATES
): SmilesLikeCandidates {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError("SMILES candidate limit must be a positive safe integer.");
  }

  const values: string[] = [];
  const seen = new Set<string>();
  const pattern = new RegExp(SMILES_LIKE_SOURCE, "gu");
  for (const match of text.matchAll(pattern)) {
    const candidate = match.groups?.smiles;
    if (candidate === undefined || seen.has(candidate)) continue;
    if (values.length === limit) {
      return Object.freeze({ values: Object.freeze(values), truncated: true });
    }
    seen.add(candidate);
    values.push(candidate);
  }
  return Object.freeze({ values: Object.freeze(values), truncated: false });
}
