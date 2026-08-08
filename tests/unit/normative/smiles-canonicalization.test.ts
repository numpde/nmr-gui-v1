import { describe, expect, it } from "vitest";

import {
  canonicalizeSmiles
} from "../../../src/features/workspace/result-presentation/smiles-canonicalization";
import {
  relateEarlierSmiles
} from "../../../src/features/workspace/result-presentation/smiles-comparison";
import {
  admitSmilesForPreparation
} from "../../../src/features/workspace/result-presentation/smiles-preparation-runtime";
import {
  SMILES_CANDIDATE_OCCURRENCE_LIMIT
} from "../../../src/features/workspace/result-presentation/smiles-like";

describe("SMILES browser canonicalization", () => {
  it("identifies alternate SMILES for the same encoded structure", () => {
    const first = canonicalizeSmiles("CCO");
    const alternate = canonicalizeSmiles("OCC");

    expect(first).toBeDefined();
    expect(alternate).toBeDefined();
    expect(first).toEqual(alternate);
    expect(first?.smiles).toBe("CCO");
    expect(first?.formula).toBe("C2H6O");
  });

  it("distinguishes opposite encoded stereo while retaining a stereoless key", () => {
    const clockwise = canonicalizeSmiles("C[C@H](O)C(=O)O");
    const anticlockwise = canonicalizeSmiles("C[C@@H](O)C(=O)O");

    expect(clockwise).toBeDefined();
    expect(anticlockwise).toBeDefined();
    expect(clockwise?.smiles).not.toBe(anticlockwise?.smiles);
    expect(clockwise?.smiles).toMatch(/@@/);
    expect(anticlockwise?.smiles).toMatch(/@/);
    expect(clockwise?.withStereo).not.toBe(anticlockwise?.withStereo);
    expect(clockwise?.withoutStereo).toBe(anticlockwise?.withoutStereo);
  });

  it("leaves malformed candidates unclassified", () => {
    expect(canonicalizeSmiles("C1CCC")).toBeUndefined();
  });

  it("rewrites a layout-sensitive input before depiction", () => {
    const input =
      "B1(OC(C(O1)(C)C)(C)C)c1ccccc1NC(c1c2ccccc2ccc1)=O";
    const canonicalized = canonicalizeSmiles(input);

    expect(canonicalized?.smiles).toBe(
      "CC1(C)OB(c2ccccc2NC(c2c(cccc3)c3ccc2)=O)OC1(C)C"
    );
    expect(canonicalizeSmiles(canonicalized?.smiles ?? "")).toEqual(
      canonicalized
    );
  });
});

describe("SMILES preparation admission", () => {
  it("skips per-candidate and aggregate excess without changing positions", () => {
    const admitted = admitSmilesForPreparation([
      "C".repeat(257),
      ...Array.from(
        { length: 33 },
        (_, index) => "C".repeat(255) + String.fromCharCode(65 + index)
      )
    ]);

    expect(admitted).toHaveLength(34);
    expect(admitted[0]).toBeNull();
    expect(admitted.slice(1, 33).every((value) => value !== null)).toBe(true);
    expect(admitted[33]).toBeNull();
  });

  it("charges repeated raw candidates only once", () => {
    const repeated = "C".repeat(256);
    expect(admitSmilesForPreparation(
      Array.from({ length: SMILES_CANDIDATE_OCCURRENCE_LIMIT }, () => repeated)
    ).every((value) => value === repeated)).toBe(true);
  });

  it("rejects callers that exceed the occurrence boundary", () => {
    expect(() => admitSmilesForPreparation(
      Array.from(
        { length: SMILES_CANDIDATE_OCCURRENCE_LIMIT + 1 },
        () => "C1CCCCC1"
      )
    )).toThrow(
      `at most ${SMILES_CANDIDATE_OCCURRENCE_LIMIT} candidates`
    );
  });
});

describe("earlier SMILES relationships", () => {
  it("partitions strict and stereoless references without double-reporting", () => {
    const first = {
      smiles: "first",
      formula: "C",
      withStereo: "a",
      withoutStereo: "x"
    } as const;
    const second = {
      smiles: "second",
      formula: "C",
      withStereo: "b",
      withoutStereo: "y"
    } as const;
    const sameAsFirst = {
      smiles: "same",
      formula: "C",
      withStereo: "a",
      withoutStereo: "x"
    } as const;
    const stereoPeerOfSecond = {
      smiles: "peer",
      formula: "C",
      withStereo: "c",
      withoutStereo: "y"
    } as const;

    expect(relateEarlierSmiles([
      first,
      second,
      sameAsFirst,
      undefined,
      stereoPeerOfSecond,
      first
    ])).toEqual([
      { sameStructure: [], sameWithoutStereo: [] },
      { sameStructure: [], sameWithoutStereo: [] },
      { sameStructure: [1], sameWithoutStereo: [] },
      { sameStructure: [], sameWithoutStereo: [] },
      { sameStructure: [], sameWithoutStereo: [2] },
      { sameStructure: [1, 3], sameWithoutStereo: [] }
    ]);
  });
});
