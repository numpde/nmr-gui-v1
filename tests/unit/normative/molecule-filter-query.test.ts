import { describe, expect, it } from "vitest";

import {
  classifyMoleculeFilterInput,
  matchesMoleculeFilter,
  resolveMoleculeFilter
} from "../../../src/features/workspace/result-presentation/molecule-filter-query";
import {
  canonicalizeSmiles
} from "../../../src/features/workspace/result-presentation/smiles-canonicalization";

describe("formula or structure filter interpretation", () => {
  it.each(["", "   ", "*"])("treats %j as no filter", (value) => {
    expect(classifyMoleculeFilterInput(value)).toEqual({ kind: "none" });
  });

  it.each([
    "C6H6O",
    "C₆H₆O",
    "C 6 H 6 O",
    "C13*",
    "C*O",
    "C14H*N3O2S2",
    "C1O1",
    "C2NO2",
    "C1N2P1S2"
  ])("gives formula notation precedence for %j", (value) => {
    expect(classifyMoleculeFilterInput(value).kind).toBe("formula");
  });

  it.each([
    "CO",
    "CCO",
    "C1CC1",
    "c1ccccc1",
    "C1=CC=CC=C1",
    "C2-N-O2",
    "C[C@H](O)C(=O)O",
    "[13CH4]",
    "[C-]#[O+]"
  ])("treats structure-preferred notation %j as a structure candidate", (value) => {
    expect(classifyMoleculeFilterInput(value)).toMatchObject({
      kind: "structure",
      smiles: value
    });
  });

  it("ignores surrounding whitespace without turning a structure into a formula", () => {
    expect(classifyMoleculeFilterInput("  CO  ")).toMatchObject({
      kind: "structure",
      smiles: "CO"
    });
    expect(classifyMoleculeFilterInput("  CCO  ")).toMatchObject({
      kind: "structure",
      smiles: "CCO"
    });
    expect(classifyMoleculeFilterInput("\tCO\n")).toMatchObject({
      kind: "structure",
      smiles: "CO"
    });
  });

  it("falls back from an unparsable ambiguous structure to a count-free formula", () => {
    const input = classifyMoleculeFilterInput("NaCl");
    expect(input).toMatchObject({ kind: "structure", smiles: "NaCl" });
    expect(resolveMoleculeFilter(input, undefined).kind).toBe("formula");
  });

  it.each([
    "C1CCC",
    "CH3COOH",
    "Xx2",
    "CCO trailing text",
    "CCO%",
    "CCO@",
    "CCO(",
    "CCO[",
    "CCO-"
  ])("does not reinterpret malformed input %j as a plausible formula", (value) => {
    const input = classifyMoleculeFilterInput(value);
    const prepared = input.kind === "structure"
      ? canonicalizeSmiles(input.smiles)
      : undefined;
    expect(resolveMoleculeFilter(input, prepared)).toEqual({ kind: "invalid" });
  });

  it("uses structure preference for CO and explicit counts for formula intent", () => {
    const methanol = requireCanonical("CO");
    const carbonMonoxide = requireCanonical("[C-]#[O+]");

    expect(matches(methanol, "CO", "withoutStereo")).toBe(true);
    expect(matches(carbonMonoxide, "CO", "withoutStereo")).toBe(false);
    expect(matches(methanol, "C1O1", "withoutStereo")).toBe(false);
    expect(matches(carbonMonoxide, "C1O1", "withoutStereo")).toBe(true);
  });

  it("gives an ambiguous counted formula precedence over its ring SMILES", () => {
    const ring = requireCanonical("C2-N-O2");
    const formulaCandidate = {
      ...requireCanonical("CC"),
      formula: "C2NO2"
    };

    expect(matches(ring, "C2NO2", "withoutStereo")).toBe(false);
    expect(matches(formulaCandidate, "C2NO2", "withoutStereo")).toBe(true);
    expect(matches(ring, "C2-N-O2", "withoutStereo")).toBe(true);
  });

  it("matches alternate aromatic notation but not constitutional isomers", () => {
    expect(matches(
      requireCanonical("C1=CC=CC=C1"),
      "c1ccccc1",
      "withoutStereo"
    )).toBe(true);
    expect(matches(requireCanonical("COC"), "CCO", "withoutStereo"))
      .toBe(false);
    expect(matches(requireCanonical("COC"), "C2H6O", "withoutStereo"))
      .toBe(true);
  });

  it.each([
    ["C[C@H](O)C(=O)O", "C[C@@H](O)C(=O)O"],
    ["F/C=C/F", "F/C=C\\F"]
  ])("applies the chosen stereo policy to %s and %s", (query, opposite) => {
    expect(matches(requireCanonical(opposite), query, "withoutStereo"))
      .toBe(true);
    expect(matches(requireCanonical(opposite), query, "withStereo"))
      .toBe(false);
  });

  it("does not treat unspecified stereo as a stereo identity", () => {
    const specified = requireCanonical("C[C@H](O)C(=O)O");
    expect(matches(specified, "CC(O)C(=O)O", "withoutStereo")).toBe(true);
    expect(matches(specified, "CC(O)C(=O)O", "withStereo")).toBe(false);
  });

  it.each([
    ["CC(=O)CC(=O)C", "CC(O)=CC(=O)C", "tautomers"],
    ["CCO", "[CH3+].[CH2-]O", "charge-separated components"],
    ["CCO", "CC.O", "connected and disconnected structures"],
    ["C", "[13CH4]", "isotopologues"]
  ])("keeps %s and %s distinct as %s", (query, candidate) => {
    expect(matches(requireCanonical(candidate), query, "withoutStereo"))
      .toBe(false);
  });

  it("ignores disconnected-component order", () => {
    expect(matches(
      requireCanonical("[Cl-].[Na+]"),
      "[Na+].[Cl-]",
      "withoutStereo"
    )).toBe(true);
  });

  it("matches isotope formulas emitted by the canonicalizer", () => {
    expect(matches(requireCanonical("[2H]C"), "CH3D", "withoutStereo"))
      .toBe(true);
    expect(matches(requireCanonical("[3H]C"), "CH3T", "withoutStereo"))
      .toBe(true);
    expect(matches(requireCanonical("C"), "CH3D", "withoutStereo"))
      .toBe(false);
  });

  it("preserves candidates for no filter, invalid input, and missing identities", () => {
    expect(matches(undefined, "", "withoutStereo")).toBe(true);
    expect(matches(undefined, "C1CCC", "withoutStereo")).toBe(true);
    expect(matches(undefined, "CCO", "withoutStereo")).toBe(false);
    expect(matches(undefined, "C2H6O", "withoutStereo")).toBe(false);
  });
});

function requireCanonical(smiles: string) {
  const canonicalized = canonicalizeSmiles(smiles);
  expect(canonicalized, `${smiles} should parse`).toBeDefined();
  return canonicalized!;
}

function matches(
  candidate: ReturnType<typeof canonicalizeSmiles>,
  value: string,
  identityKey: "withStereo" | "withoutStereo"
): boolean {
  const input = classifyMoleculeFilterInput(value);
  const prepared = input.kind === "structure"
    ? canonicalizeSmiles(input.smiles)
    : undefined;
  return matchesMoleculeFilter(
    candidate,
    resolveMoleculeFilter(input, prepared),
    identityKey
  );
}
