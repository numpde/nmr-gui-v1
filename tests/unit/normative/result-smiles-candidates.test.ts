import { describe, expect, it } from "vitest";

import {
  findResultSmilesCandidates
} from "../../../src/features/workspace/result-presentation/result-smiles-candidates";
import {
  SMILES_CANDIDATE_OCCURRENCE_LIMIT,
  SMILES_DISCOVERY_CODE_UNIT_LIMIT
} from "../../../src/features/workspace/result-presentation/smiles-like";

describe("result SMILES candidate discovery", () => {
  it("uses every explicit JSON smiles value in traversal order", () => {
    const result = findResultSmilesCandidates(JSON.stringify({
      candidates: [
        { rank: 1, smiles: "CCO" },
        { rank: 2, smiles: "C[C@H](O)C(=O)O" },
        { rank: 3, smiles: "c1ccccc1" }
      ]
    }));

    expect(result).toEqual({
      values: ["CCO", "C[C@H](O)C(=O)O", "c1ccccc1"],
      truncated: false
    });
  });

  it("retains repeated explicit occurrences and ignores empty or non-string values", () => {
    const result = findResultSmilesCandidates(JSON.stringify({
      smiles: "",
      candidates: [
        { smiles: "CCO" },
        { smiles: 17 },
        { nested: { smiles: "CCO" } }
      ]
    }));

    expect(result).toEqual({ values: ["CCO", "CCO"], truncated: false });
  });

  it("does not rediscover lexical candidates when explicit values exist", () => {
    expect(findResultSmilesCandidates(JSON.stringify({
      smiles: "CCO",
      note: "A second textual candidate is C1CCCCC1."
    }))).toEqual({ values: ["CCO"], truncated: false });
  });

  it("falls back when JSON has no explicit smiles value", () => {
    expect(findResultSmilesCandidates(JSON.stringify({
      candidate: "CCO",
      note: "The retained mixed-text candidate is C1CCCCC1."
    }))).toEqual({ values: ["C1CCCCC1"], truncated: false });
  });

  it("falls back for invalid or duplicate-name JSON", () => {
    expect(findResultSmilesCandidates("Result: C1CCCCC1")).toEqual({
      values: ["C1CCCCC1"],
      truncated: false
    });
    expect(findResultSmilesCandidates(
      '{"smiles":"C1CCCCC1","smiles":"N#CCCC"}'
    )).toEqual({
      values: ["C1CCCCC1", "N#CCCC"],
      truncated: false
    });
  });

  it("bounds explicit occurrences without inspecting the remainder", () => {
    const result = findResultSmilesCandidates(JSON.stringify({
      candidates: Array.from(
        { length: SMILES_CANDIDATE_OCCURRENCE_LIMIT + 1 },
        () => ({ smiles: "CCO" })
      )
    }));

    expect(result.values).toHaveLength(SMILES_CANDIDATE_OCCURRENCE_LIMIT);
    expect(result.values.every((value) => value === "CCO")).toBe(true);
    expect(result.truncated).toBe(true);
  });

  it("traverses deeply nested JSON without using the JavaScript call stack", () => {
    const depth = 2_000;
    const text = "[".repeat(depth) + '{"smiles":"CCO"}' + "]".repeat(depth);

    expect(findResultSmilesCandidates(text)).toEqual({
      values: ["CCO"],
      truncated: false
    });
  });

  it("uses bounded mixed-text discovery for an oversized JSON result", () => {
    const result = findResultSmilesCandidates(JSON.stringify({
      note: `C1CCCCC1 ${"x".repeat(SMILES_DISCOVERY_CODE_UNIT_LIMIT)}`,
      smiles: "CCO"
    }));

    expect(result).toEqual({ values: ["C1CCCCC1"], truncated: true });
  });
});
