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
const DEFINITE_NON_SMILES_SEPARATOR = /[\s,;'"`{}]/u;

export const SMILES_DISCOVERY_CODE_UNIT_LIMIT = 65_536;
export const SMILES_CANDIDATE_OCCURRENCE_LIMIT = 100;

export type SmilesCandidateOccurrences = Readonly<{
  values: readonly string[];
  truncated: boolean;
}>;

/** Find likely SMILES spans without claiming chemical validity. */
export function findSmilesLikeCandidates(
  text: string
): SmilesCandidateOccurrences {
  const values: string[] = [];
  const sourceTruncated = text.length > SMILES_DISCOVERY_CODE_UNIT_LIMIT;
  const searchable = sourceTruncated
    ? closedSearchPrefix(text)
    : text;
  const pattern = new RegExp(SMILES_LIKE_SOURCE, "gu");
  for (const match of searchable.matchAll(pattern)) {
    const candidate = match.groups?.smiles;
    if (candidate === undefined) continue;
    if (values.length === SMILES_CANDIDATE_OCCURRENCE_LIMIT) {
      return Object.freeze({ values: Object.freeze(values), truncated: true });
    }
    values.push(candidate);
  }
  return Object.freeze({
    values: Object.freeze(values),
    truncated: sourceTruncated
  });
}

function closedSearchPrefix(text: string): string {
  const prefix = text.slice(0, SMILES_DISCOVERY_CODE_UNIT_LIMIT);
  for (let index = prefix.length - 1; index >= 0; index -= 1) {
    if (DEFINITE_NON_SMILES_SEPARATOR.test(prefix[index]!)) {
      return prefix.slice(0, index + 1);
    }
  }
  return "";
}
