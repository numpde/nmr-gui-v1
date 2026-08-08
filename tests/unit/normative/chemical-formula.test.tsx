// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChemicalFormula } from "../../../src/features/workspace/result-presentation/MoleculeStructure";

describe("ChemicalFormula", () => {
  it("renders element counts as subscripts while preserving the full formula accessibly", () => {
    render(<ChemicalFormula formula="C15H19NO3" />);

    const formula = screen.getByRole("code", {
      name: "Molecular formula C15H19NO3"
    });
    expect(formula.textContent).toBe("C15H19NO3");
    expect(Array.from(formula.querySelectorAll("sub"), (subscript) => subscript.textContent))
      .toEqual(["15", "19", "3"]);
  });
});
