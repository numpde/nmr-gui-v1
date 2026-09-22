import { describe, expect, it } from "vitest";

import { matchesMolecularFormulaFilter } from "../../../src/features/workspace/result-presentation/smiles-formula-filter";

describe("matchesMolecularFormulaFilter", () => {
  it.each([
    ["C13H11NO3", "C13H11NO3"],
    ["C17H16N2O3", "C₁₇H₁₆N₂O₃"],
    ["C13H11NO3", " C13 H11 N O3 "],
    ["C13H11NO3", "C13*"],
    ["C13H11NO3", "C 13 *"],
    ["C13H11NO3", "C13 N *"],
    ["C13H11NO3", "N C13 *"],
    ["C13H11NO3", "C13N*"],
    ["C13H11NO3", "C13H11NO3*"],
    ["C13H11NO3", "O3 N C13 H11"],
    ["C13H11NO3", "C13H11*"],
    ["C13H11NO3", "C13H11N1O3*"],
    ["C12H12NOBr", "C12 * H12 *"],
    ["C12H12NOBr", "* C12 N * H12 *"],
    ["C12H12NOBr", "C12*H12"],
    ["C14H16N3O2S2", "C14H*N3O2S2"],
    ["C14H16N3O2S2", "C14 H* N3 O2 S2"],
    ["C14H28N3O2S2", "C14H*N3O2S2"],
    ["C14HN3O2S2", "C14H*N3O2S2"],
    ["C14H16BrN3O2S2", "C14H*N3O2S2*"],
    ["NaCl", "NaCl"],
    ["CH3D", "CH3D"],
    ["CH3T", "CH3T"],
    ["C6H6", "C6H6"],
    ["C6H6", "C6*"],
    ["C2H6O", "C2H6O*"]
  ])("accepts formula %j with filter %j", (formula, filter) => {
    expect(matchesMolecularFormulaFilter(formula, filter)).toBe(true);
  });

  it.each([
    ["C13H11NO3", "C12*"],
    ["C113H11NO3", "C13*"],
    ["C130H11NO3", "C13*"],
    ["C13H11NO3", "C13H10N O3*"],
    ["C13H11NO3", "C13N2*"],
    ["C13H11NO3", "C13H11NO2*"],
    ["C13H11NO3", "C13H10*"],
    ["C13H11NO3", "C13H11N2*"],
    ["C13H11N2O3", "C13N*"],
    ["C15H16N3O2S2", "C14H*N3O2S2"],
    ["C14H16N2O2S2", "C14H*N3O2S2"],
    ["C14H16N3O3S2", "C14H*N3O2S2"],
    ["C14H16N3O2S", "C14H*N3O2S2"],
    ["C14H16BrN3O2S2", "C14H*N3O2S2"],
    ["C14N3O2S2", "C14H*N3O2S2"],
    ["C13H11NO3", "C13H11NO3H"],
    ["C13H11NO3", "C13H11"],
    ["NaCl", "N*"],
    ["C6H6", "C13*"],
    ["C13H11NO3", "C13**"],
    ["C13H11NO3", "C13**H11"],
    ["C13H11NO3", "C0*"],
    ["C13H11NO3", "C-1*"],
    ["C13H11NO3", "c13*"],
    ["C13H11NO3", "C3C10H11NO3"],
    ["C27H35Cl2N4O6P", "C20C7Cl2N4O6P"],
    ["C13H11NO3", "Xx2*"]
  ])("rejects formula %j with filter %j", (formula, filter) => {
    expect(matchesMolecularFormulaFilter(formula, filter)).toBe(false);
  });

  it.each([
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6P"],
    ["C27H35Cl2N4O6P", "P O6 N4 Cl2 H35 C27"],
    ["C27H35Cl2N4O6P", "C 27 Cl 2 *"],
    ["C27H35Cl2N4O6P", "Cl2C27*"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6*"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6P1*"],
    ["C27H35BrN4O6P", "C27BrN4*"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6P1"]
  ])("accepts complex formula %j with variant filter %j", (formula, filter) => {
    expect(matchesMolecularFormulaFilter(formula, filter)).toBe(true);
  });

  it.each([
    ["C27H35Cl2N4O6P", "C27H35ClN4O6P"],
    ["C27H35Cl2N4O6P", "C27H35Cl3*"],
    ["C27H35Cl2N4O6P", "C27H35Br*"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N5*"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O7*"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6P2*"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6P*H"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6P**"],
    ["C27H35Cl2N4O6P", "C27H35Cl2N4O6X*"],
    ["C27H35Cl2N4O6P", "C9007199254740992H*"]
  ])("rejects complex formula %j with near-miss filter %j", (formula, filter) => {
    expect(matchesMolecularFormulaFilter(formula, filter)).toBe(false);
  });

  it.each(["", "   ", "*"]) (
    "does not require a prepared formula when %j applies no filter",
    (filter) => expect(matchesMolecularFormulaFilter(undefined, filter)).toBe(true)
  );

  it("cannot match an unavailable formula against an active filter", () => {
    expect(matchesMolecularFormulaFilter(undefined, "C13*")).toBe(false);
  });
});
