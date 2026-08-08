import { describe, expect, it } from "vitest";

import { matchesMolecularFormulaFilter } from "../../../src/features/workspace/result-presentation/smiles-formula-filter";

describe("matchesMolecularFormulaFilter", () => {
  it.each([
    ["C13H11NO3", "C13H11NO3"],
    ["C13H11NO3", " C13 H11 N O3 "],
    ["C13H11NO3", "C13*"],
    ["C13H11NO3", "C 13 *"],
    ["C13H11NO3", "C13 N *"],
    ["C13H11NO3", "N C13 *"],
    ["C13H11NO3", "C13N*"],
    ["C13H11NO3", "C13H11NO3*"],
    ["C3C10H11NO3", "C13*"],
    ["C13H11NO3", "O3 N C13 H11"],
    ["C13H11NO3", "C13H11*"],
    ["C13H11NO3", "C13H11N1O3*"],
    ["NaCl", "NaCl"],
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
    ["C13H11NO3", "C13H11NO3H"],
    ["C13H11NO3", "C13H11"],
    ["NaCl", "N*"],
    ["C6H6", "C13*"],
    ["C13H11NO3", "C13**"],
    ["C13H11NO3", "C13*H11"],
    ["C13H11NO3", "C0*"],
    ["C13H11NO3", "C-1*"],
    ["C13H11NO3", "c13*"]
  ])("rejects formula %j with filter %j", (formula, filter) => {
    expect(matchesMolecularFormulaFilter(formula, filter)).toBe(false);
  });

  it.each(["", "   ", "*"]) (
    "treats %j as no filter",
    (filter) => expect(matchesMolecularFormulaFilter("C13H11NO3", filter)).toBe(true)
  );
});
