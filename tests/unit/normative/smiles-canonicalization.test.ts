import { describe, expect, it } from "vitest";

import {
  canonicalizeSmiles
} from "../../../src/features/workspace/result-presentation/smiles-canonicalization";
import {
  relateEarlierSmiles
} from "../../../src/features/workspace/result-presentation/smiles-comparison";
import {
  admitSmilesForComparison
} from "../../../src/features/workspace/result-presentation/smiles-comparison-runtime";

describe("SMILES browser canonicalization", () => {
  it("identifies alternate SMILES for the same encoded structure", () => {
    const first = canonicalizeSmiles("CCO");
    const alternate = canonicalizeSmiles("OCC");

    expect(first).toBeDefined();
    expect(alternate).toBeDefined();
    expect(first).toEqual(alternate);
  });

  it("distinguishes opposite encoded stereo while retaining a stereoless key", () => {
    const clockwise = canonicalizeSmiles("C[C@H](O)C(=O)O");
    const anticlockwise = canonicalizeSmiles("C[C@@H](O)C(=O)O");

    expect(clockwise).toBeDefined();
    expect(anticlockwise).toBeDefined();
    expect(clockwise?.withStereo).not.toBe(anticlockwise?.withStereo);
    expect(clockwise?.withoutStereo).toBe(anticlockwise?.withoutStereo);
  });

  it("leaves malformed candidates unclassified", () => {
    expect(canonicalizeSmiles("C1CCC")).toBeUndefined();
  });
});

describe("SMILES comparison admission", () => {
  it("skips per-candidate and aggregate excess without changing positions", () => {
    const admitted = admitSmilesForComparison([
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
    expect(admitSmilesForComparison(
      Array.from({ length: 100 }, () => repeated)
    ).every((value) => value === repeated)).toBe(true);
  });

  it("rejects callers that exceed the occurrence boundary", () => {
    expect(() => admitSmilesForComparison(
      Array.from({ length: 101 }, () => "C1CCCCC1")
    )).toThrow("at most 100 candidates");
  });
});

describe("earlier SMILES relationships", () => {
  it("partitions strict and stereoless references without double-reporting", () => {
    const first = { withStereo: "a", withoutStereo: "x" } as const;
    const second = { withStereo: "b", withoutStereo: "y" } as const;
    const sameAsFirst = { withStereo: "a", withoutStereo: "x" } as const;
    const stereoPeerOfSecond = { withStereo: "c", withoutStereo: "y" } as const;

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
