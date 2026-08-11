import { describe, expect, it } from "vitest";

import {
  findSmilesLikeCandidates,
  SMILES_CANDIDATE_OCCURRENCE_LIMIT,
  SMILES_DISCOVERY_CODE_UNIT_LIMIT
} from "../../../src/features/workspace/result-presentation/smiles-like";

describe("SMILES-like result postprocessing", () => {
  it("retains valid and malformed generated candidates", () => {
    const target = "N#CCC(C#N)CC#Cc1ccccc1";
    const malformed = ["C1CCC", "C#C#CC", "C(C)(C)(C"];
    const text = `Target: \`${target}\`. Invalid generations: ${malformed.join(", ")}.`;

    expect(findSmilesLikeCandidates(text)).toEqual({
      values: [target, ...malformed],
      truncated: false
    });
  });

  it("rejects ambiguous prose, spectra, identifiers, and formula notation", () => {
    const text = `
      The control remained ON, but NO action was required and the CON report stayed unchanged.
      CNN, BBC, CBS, CSS, JSON, CISCO, and UNESCO are names or acronyms in this paragraph.
      The examples discuss CO, NO, ON, C, N, O, I, B2B, CO2, N2O, H2O, and Fe2O3 as prose or formulae.

      The spectrum was recorded as 13C NMR at 400 MHz in CDCl3, then repeated in DMSO-d6 and CD3OD.
      Reported peaks were 7.30-7.22 (m, 8H), 7.07 (d, J = 8.1 Hz, 1H), and 2.36 (s, 3H).
      Processed form: [('m', [], '8H', 7.3, 7.22), ('d', ['8.1Hz'], '1H', 7.07, 7.07)].
      The molecular formula was C13H10N2; this fixture does not use formulae as structure strings.

      The source DOI is 10.1002_ajoc.202400212 and its page coordinates are [0.118 0.844 0.238 0.903].
      RSC identifiers include 10.1039_c4cc00962b and 10.1039_c8sc03730b.
      The digest is sha256:9f6147353e1620a36dfbebacd28f8db55b72fdebf12f49f6fae7b9ca41cfd844.
      The UUID is 019f705f-bbd7-7573-9460-2168e55cf46c and version is 1.2.3.
      Paths such as /home/example/repos/magnet/src and fields such as source.nmr.init are ordinary text.

      {"schema_id":"magnet.e01.generation_observation.v1","atom_counts":{"C":13,"N":2}}
      {"decode":{"do_sample":true,"temperature":"0.9","top_p":"0.95","num_return_sequences":10}}
      The token names "C", "N", "#", "(", and ")" are separate JSON values, not one candidate.

      Use [INFO][DEBUG], <section>, (parenthetical prose), and {configuration} as markup.
      The languages C++, C#, Python, SQL, and R appear in this sentence.
      Array syntax includes [], [1, 2, 3], [[0.1, 0.2]], and matrix[batch][position].
      Shell syntax includes $HOME, \${PATH}, ./relative/path, --flag=value, and process->status.

      Branch A(B) and sequence A1B2 are identifiers, while ticket B2B-104 remains an issue key.
      Temperatures ranged from -20 to +80 C; concentrations were 0.10 M and 5 mol percent.
      Nothing in this handwritten file is intended to denote a SMILES-like model generation.
    `;

    expect(findSmilesLikeCandidates(text).values).toEqual([]);
  });

  it("recovers long unpunctuated atom chains but not short ambiguous ones", () => {
    expect(findSmilesLikeCandidates(
      "Candidate CCCCCCCCCCC; words CO, CCO, and NO."
    ).values)
      .toEqual(["CCCCCCCCCCC"]);
  });

  it("preserves every candidate occurrence in source order", () => {
    expect(findSmilesLikeCandidates("C1CCCCC1 then N#CCCC and C1CCCCC1").values)
      .toEqual(["C1CCCCC1", "N#CCCC", "C1CCCCC1"]);
  });

  it("bounds occurrences without claiming the remainder was inspected", () => {
    const candidates = Array.from(
      { length: SMILES_CANDIDATE_OCCURRENCE_LIMIT + 1 },
      () => "C1CCCCC1"
    ).join(" ");

    const result = findSmilesLikeCandidates(candidates);

    expect(result.values).toHaveLength(SMILES_CANDIDATE_OCCURRENCE_LIMIT);
    expect(result.truncated).toBe(true);
  });

  it("bounds source scanning while retaining candidates inside the boundary", () => {
    const boundaryCandidate = "C1CCCCC1";
    expect(findSmilesLikeCandidates(
      " ".repeat(
        SMILES_DISCOVERY_CODE_UNIT_LIMIT - boundaryCandidate.length
      ) + boundaryCandidate
    )).toEqual({ values: [boundaryCandidate], truncated: false });

    const prefix = "Candidate C1CCCCC1 ";
    const result = findSmilesLikeCandidates(
      prefix + "x".repeat(SMILES_DISCOVERY_CODE_UNIT_LIMIT) + " N#CCCC"
    );

    expect(result).toEqual({ values: ["C1CCCCC1"], truncated: true });
  });

  it.each(["C1CCC-C", "C1CCC%12CC"])(
    "does not admit a token split by the source boundary: %s",
    (crossingCandidate) => {
      const text = " ".repeat(
        SMILES_DISCOVERY_CODE_UNIT_LIMIT - 5
      ) + crossingCandidate;

      expect(findSmilesLikeCandidates(text)).toEqual({
        values: [],
        truncated: true
      });
    }
  );
});
