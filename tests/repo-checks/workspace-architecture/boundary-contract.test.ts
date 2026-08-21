// Semantic controllers and the panel presentation retain narrow execution
// boundaries in the completed workspace architecture.

import { basename } from "node:path";
import { describe, it } from "vitest";

import {
  APP,
  COLUMN_BOOTSTRAP,
  COLUMN_WORKSPACE,
  COORDINATOR_ROOT,
  JOB_PANEL_BINDINGS,
  PANEL_BOOTSTRAP,
  WORKSPACE,
  PANEL_WORKSPACE,
  appFiles,
  appInspector,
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

function runtimeClosure(root: string): ReadonlySet<string> {
  const graph = appInspector.runtimeGraph(appFiles);
  const reached = new Set<string>();
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || reached.has(current)) continue;
    reached.add(current);
    pending.push(...(graph.get(current) ?? []));
  }
  return reached;
}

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

  it("view bindings own panel-model construction without execution authority", () => {
    const violations: string[] = [];
    for (const owner of [PANEL_WORKSPACE, JOB_PANEL_BINDINGS]) {
      for (const edge of inspector.imports(owner)) {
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
              owner,
              edge.source,
              "view binding owns execution capability"
            )
          );
        }
      }
    }

    const sharedConstructors = new Set(
      inspector.imports(JOB_PANEL_BINDINGS)
        .filter((edge) => importBase(edge.source).endsWith("-panel-model"))
        .flatMap((edge) => edge.bindings.map((binding) => binding.importedName))
    );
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
      const expected = [
        sharedConstructors.has(constructor)
          ? JOB_PANEL_BINDINGS
          : PANEL_WORKSPACE
      ];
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

  it("keeps panel and column presentations isolated", () => {
    const columnGraph = runtimeClosure(COLUMN_BOOTSTRAP);
    const panelGraph = runtimeClosure(PANEL_BOOTSTRAP);
    const violations: string[] = [];
    if (!columnGraph.has(COLUMN_WORKSPACE)) {
      violations.push("column bootstrap does not reach ColumnWorkspace");
    }
    if (!columnGraph.has(WORKSPACE)) {
      violations.push("column bootstrap does not reach Workspace");
    }
    for (const forbidden of [
      APP,
      PANEL_BOOTSTRAP,
      PANEL_WORKSPACE
    ]) {
      if (columnGraph.has(forbidden)) {
        violations.push(`column graph reaches ${appInspector.relative(forbidden)}`);
      }
    }
    for (const forbidden of [COLUMN_BOOTSTRAP, COLUMN_WORKSPACE]) {
      if (panelGraph.has(forbidden)) {
        violations.push(`panel graph reaches ${appInspector.relative(forbidden)}`);
      }
    }
    expectNoViolations(violations);
  });

});
