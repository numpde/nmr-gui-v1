// Semantic controllers and the panel presentation retain narrow execution
// boundaries in the completed workspace architecture.

import { basename } from "node:path";
import { describe, it } from "vitest";

import {
  COORDINATOR_ROOT,
  WORKSPACE,
  PANEL_WORKSPACE,
  browserGlobalViolations,
  callOwnership,
  expectNoViolations,
  importBase,
  importViolation,
  inspector,
  isControllerHookImport,
  isControllerImport,
  isPanelComponentImport,
  relativeWorkspace,
  runnerInventory,
  WORKSPACE_VIEW,
  workspaceFiles
} from "./support";
import {
  exportedCallableNames,
  exportedSurfaceNames
} from "./inspection";

function panelModelConstructor(file: string): string {
  return basename(file, ".ts").replace(
    /-([a-z])/g,
    (_match, letter: string) => letter.toUpperCase()
  );
}

describe("workspace execution boundaries", () => {
  it("semantic controllers expose no execution capability", () => {
    const violations: string[] = [];
    const runnerNames = new Set(runnerInventory());
    const files = workspaceFiles.filter((file) =>
      /-controller\.ts$/.test(file) &&
      !/\/use-[^/]+-controller\.ts$/.test(file)
    );
    for (const file of files) {
      violations.push(...browserGlobalViolations(file));
      for (const edge of inspector.imports(file)) {
        const base = importBase(edge.source);
        if (
          edge.source === "react" ||
          isPanelComponentImport(edge.source) ||
          base.endsWith("-panel-model") ||
          base === "PanelWorkspace" ||
          base === "workspace-ports" ||
          base.startsWith("signed-request") ||
          base === "request-lifetime" ||
          base === "credential-persistence" ||
          edge.bindings.some((binding) => /^run[A-Z]/.test(binding.importedName)) ||
          (edge.resolved !== null &&
            edge.resolved.startsWith(`${COORDINATOR_ROOT}/`))
        ) {
          violations.push(
            importViolation(file, edge.source, "controller crosses its semantic boundary")
          );
        }
      }
      for (const call of callOwnership(runnerNames, [file])) {
        violations.push(
          `${relativeWorkspace(file)}:${call.line} calls API runner ${call.name}`
        );
      }
      for (const capability of exportedSurfaceNames(inspector.tree(file))) {
        if (["publish", "revise", "transition"].includes(capability)) {
          violations.push(
            `${relativeWorkspace(file)} exports generic ${capability} capability`
          );
        }
      }
    }
    expectNoViolations(violations);
  });

  it("PanelWorkspace owns panel presentation without execution authority", () => {
    const violations: string[] = [];
    for (const edge of inspector.imports(PANEL_WORKSPACE)) {
      const base = importBase(edge.source);
      if (
        isControllerImport(edge.source) ||
        isControllerHookImport(edge.source) ||
        base === "workspace-ports" ||
        base.startsWith("signed-request") ||
        base === "request-lifetime" ||
        (base === "client" && edge.source.includes("/api/")) ||
        base === "credential-persistence" ||
        base === "client-signing-credential" ||
        base === "remembered-signing-credential" ||
        edge.bindings.some((binding) => /^run[A-Z]/.test(binding.importedName)) ||
        (edge.resolved !== null &&
          edge.resolved.startsWith(`${COORDINATOR_ROOT}/`))
      ) {
        violations.push(
          importViolation(
            PANEL_WORKSPACE,
            edge.source,
            "panel presentation owns execution capability"
          )
        );
      }
    }

    for (const model of workspaceFiles.filter((file) =>
      /-panel-model\.ts$/.test(file)
    )) {
      const constructor = panelModelConstructor(model);
      if (!exportedCallableNames(inspector.tree(model)).includes(constructor)) {
        violations.push(
          `${relativeWorkspace(model)} does not export ${constructor}`
        );
        continue;
      }
      const owners = [...new Set(
        callOwnership(new Set([constructor])).map((call) => call.owner)
      )].sort();
      const expected = [PANEL_WORKSPACE];
      if (JSON.stringify(owners) !== JSON.stringify(expected)) {
        violations.push(
          `${relativeWorkspace(model)} constructor owners ${JSON.stringify(
            owners.map((owner) => relativeWorkspace(owner))
          )} do not equal ${JSON.stringify(
            expected.map((owner) => relativeWorkspace(owner))
          )}`
        );
      }
    }
    for (const edge of inspector.imports(WORKSPACE)) {
      if (isPanelComponentImport(edge.source) || importBase(edge.source).endsWith("-panel-model")) {
        violations.push(
          importViolation(WORKSPACE, edge.source, "Workspace imports panel presentation")
        );
      }
    }
    expectNoViolations(violations);
  });

  it("keeps the workspace view contract independent of presentations and execution authority", () => {
    const violations = inspector.imports(WORKSPACE_VIEW)
      .filter((edge) => {
        const base = importBase(edge.source);
        return isPanelComponentImport(edge.source) ||
          base.endsWith("-panel-model") ||
          isControllerImport(edge.source) ||
          isControllerHookImport(edge.source) ||
          base === "workspace-ports" ||
          base.startsWith("signed-request") ||
          base === "request-lifetime" ||
          base === "PanelWorkspace";
      })
      .map((edge) => importViolation(
        WORKSPACE_VIEW,
        edge.source,
        "view contract imports presentation or execution authority"
      ));
    expectNoViolations(violations);
  });

});
