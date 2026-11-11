// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SmilesBrowserTools } from "../../../src/features/workspace/result-presentation/SmilesBrowserTools";
import type { CanonicalizedSmiles } from "../../../src/features/workspace/result-presentation/smiles-canonicalization";
import { prepareSmiles } from "../../../src/features/workspace/result-presentation/smiles-preparation-runtime";

vi.mock("../../../src/features/workspace/result-presentation/smiles-preparation-runtime", () => ({
  prepareSmiles: vi.fn()
}));
vi.mock("../../../src/features/workspace/result-presentation/MoleculeStructure", () => ({
  MoleculeStructure: ({ smiles }: { smiles: string }) =>
    <section aria-label="Structure preview">{smiles}</section>,
  MoleculeLoadingIndicator: ({ label }: { label: string }) =>
    <span role="status" aria-label={label} />
}));

const smiles = ["C[C@H](O)C(=O)O", "C[C@@H](O)C(=O)O", "c1ccccc1"] as const;
// A and B share a group only when stereochemistry is ignored; C is unrelated.
const prepared: readonly CanonicalizedSmiles[] = smiles.map((value, index) => ({
  smiles: value,
  formula: index < 2 ? "C3H6O3" : "C6H6",
  withStereo: `molecule-${index}`,
  withoutStereo: index < 2 ? "stereoisomer-pair" : "benzene"
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function candidate(index: number): HTMLButtonElement {
  return screen.getByRole("button", { name: `${index + 1}. ${smiles[index]}` });
}

function copy(index: number): HTMLButtonElement {
  return screen.getByRole("button", { name: `Copy SMILES candidate ${index + 1}` });
}

function grouping(): HTMLSelectElement {
  return screen.getByRole("combobox", { name: "Group candidates" });
}

function filter(): HTMLInputElement {
  return screen.getByRole("searchbox", { name: "Filter by molecular formula or SMILES" });
}

function toggle(expanded: boolean): HTMLButtonElement {
  return screen.getByRole("button", {
    name: `${expanded ? "Collapse" : "Expand"} group of 2 molecules`
  });
}

function expectSelection(index: number | undefined): void {
  const selected = screen.queryAllByRole("button", { pressed: true });
  const drawing = screen.queryByRole("region", { name: "Structure preview" });
  if (index === undefined) {
    expect(selected).toEqual([]);
    expect(drawing).toBeNull();
  } else {
    expect(selected).toEqual([candidate(index)]);
    expect(drawing?.textContent).toBe(smiles[index]);
  }
}

async function mountPending() {
  let resolve!: (value: readonly CanonicalizedSmiles[]) => void;
  const pending = new Promise<readonly CanonicalizedSmiles[]>((complete) => { resolve = complete; });
  vi.mocked(prepareSmiles).mockReturnValue(pending);
  const user = userEvent.setup();
  render(<>
    <SmilesBrowserTools text={JSON.stringify(smiles.map((value) => ({ smiles: value })))} />
    <button type="button">Outside the molecule browser</button>
  </>);
  await waitFor(() => expect(prepareSmiles).toHaveBeenCalledOnce());
  expect(vi.mocked(prepareSmiles).mock.calls[0]?.[0]).toEqual(smiles);
  return {
    user,
    complete: async () => {
      await act(async () => { resolve(prepared); await pending; });
    }
  };
}

async function mountReady() {
  const view = await mountPending();
  await view.complete();
  return view;
}

describe("molecule browser selection and keyboard focus", () => {
  it("shows the first member of an unselected collapsed group without selecting or drawing it", async () => {
    await mountReady();
    expect(candidate(0)).toBeDefined();
    expect(screen.queryByRole("button", { name: `2. ${smiles[1]}` })).toBeNull();
    expect(candidate(2)).toBeDefined();
    expectSelection(undefined);
  });

  it("keeps focus on the group toggle and never selects a molecule by expanding or collapsing", async () => {
    const { user } = await mountReady();
    await user.click(toggle(false));
    expect(document.activeElement).toBe(toggle(true));
    expect(candidate(1)).toBeDefined();
    expectSelection(undefined);
    await user.click(toggle(true));
    expect(document.activeElement).toBe(toggle(false));
    expectSelection(undefined);
  });

  it("draws the selected member, retains focus on selection, and represents that member after collapse", async () => {
    const { user } = await mountReady();
    await user.click(toggle(false));
    await user.click(candidate(1));
    expect(document.activeElement).toBe(candidate(1));
    expectSelection(1);
    await user.click(toggle(true));
    expect(document.activeElement).toBe(toggle(false));
    expectSelection(1);
    expect(screen.queryByRole("button", { name: `1. ${smiles[0]}` })).toBeNull();
    await user.click(toggle(false));
    expect(document.activeElement).toBe(toggle(true));
    expectSelection(1);
  });

  it("keeps the grouping control focused and the selected molecule drawn through grouping changes", async () => {
    const { user } = await mountReady();
    await user.click(toggle(false));
    await user.click(candidate(1));
    await user.click(toggle(true));
    for (const mode of ["none", "stereo-identity", "stereo-isomerism"]) {
      await user.selectOptions(grouping(), mode);
      expect(document.activeElement).toBe(grouping());
      expectSelection(1);
    }
    expect(screen.queryByRole("button", { name: `1. ${smiles[0]}` })).toBeNull();
  });

  it("keeps filtering focused and retains a selected molecule that still matches", async () => {
    const { user } = await mountReady();
    await user.click(toggle(false));
    await user.click(candidate(1));
    await user.type(filter(), "C3H6O3");
    expect(document.activeElement).toBe(filter());
    expectSelection(1);
    expect(screen.queryByRole("button", { name: `3. ${smiles[2]}` })).toBeNull();
  });

  it("clears the displayed selection when filtering excludes it instead of choosing a matching molecule", async () => {
    const { user } = await mountReady();
    await user.click(toggle(false));
    await user.click(candidate(1));
    await user.type(filter(), "C6H6");
    expect(document.activeElement).toBe(filter());
    expect(candidate(2)).toBeDefined();
    expectSelection(undefined);
  });

  it("copies A without changing selected or drawn B, keeping focus on Copy A", async () => {
    const { user } = await mountReady();
    await user.click(toggle(false));
    await user.click(candidate(1));
    await user.click(copy(0));
    expect(await navigator.clipboard.readText()).toBe(smiles[0]);
    expect(document.activeElement).toBe(copy(0));
    expectSelection(1);
  });

  it("retains the selected molecule's focused selector when background preparation regroups it", async () => {
    const { user, complete } = await mountPending();
    await user.click(candidate(1));
    expect(document.activeElement).toBe(candidate(1));
    await complete();
    expectSelection(1);
    expect(document.activeElement).toBe(candidate(1));
  });

  it.each(["selection", "copy"] as const)(
    "keeps A's focused %s control visible through background regrouping while B remains selected and drawn",
    async (action) => {
      const { user, complete } = await mountPending();
      await user.click(candidate(1));
      // Navigate back from B without changing which molecule is selected.
      await user.tab({ shift: true });
      if (action === "selection") await user.tab({ shift: true });
      expect(document.activeElement).toBe(action === "copy" ? copy(0) : candidate(0));
      await complete();
      expectSelection(1);
      expect(toggle(true).getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(action === "copy" ? copy(0) : candidate(0));
    }
  );

  it.each(["search", "outside"] as const)(
    "does not take focus back from %s when preparation finishes",
    async (destination) => {
      const { user, complete } = await mountPending();
      await user.click(candidate(1));
      const target = destination === "search" ? filter() :
        screen.getByRole("button", { name: "Outside the molecule browser" });
      await user.click(target);
      await complete();
      expect(document.activeElement).toBe(target);
      expectSelection(1);
      expect(toggle(false).getAttribute("aria-expanded")).toBe("false");
    }
  );
});
