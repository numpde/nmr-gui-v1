// Future layer contracts: panel models and request preparation remain pure
// values, detached from runtime, controller, and diagnostic ownership.

import { describe, it } from "vitest";

import {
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
  workspaceFiles
} from "./workspace-architecture-support";

describe("workspace future pure-layer architecture", () => {
  it("sunset: panel models are pure detached projections", () => {
    const violations: string[] = [];
    for (const file of workspaceFiles.filter((candidate) =>
      /-panel-model\.ts$/.test(candidate)
    )) {
      for (const edge of inspector.imports(file)) {
        const base = importBase(edge.source);
        if (
          edge.source === "react" ||
          isPanelComponentImport(edge.source) ||
          isControllerImport(edge.source) ||
          isControllerHookImport(edge.source) ||
          base === "workspace-ports" ||
          base.startsWith("signed-request") ||
          base === "request-lifetime" ||
          base === "credential-persistence" ||
          base === "credential-import-runtime" ||
          base === "use-credential-import-runtime" ||
          base === "use-tab-local-recovery-guard" ||
          /^browser-/.test(base) ||
          /-browser(?:-|$)/.test(base) ||
          base === "NmrWorkspace" ||
          base === "WorkspaceProjection"
        ) {
          violations.push(
            importViolation(
              file,
              edge.source,
              "panel model crosses its pure projection boundary"
            )
          );
        }
      }
    }
    expectNoViolations(violations);
  });

  it("sunset: request preparation owns no diagnostics or full ports", () => {
    const violations: string[] = [];
    const runnerNames = new Set(runnerInventory());
    for (const file of workspaceFiles.filter((candidate) =>
      /request-preparation\.ts$/.test(candidate)
    )) {
      for (const edge of inspector.imports(file)) {
        const base = importBase(edge.source);
        if (
          edge.source === "react" ||
          isControllerImport(edge.source) ||
          isControllerHookImport(edge.source) ||
          isPanelComponentImport(edge.source) ||
          base.endsWith("-panel-model") ||
          base === "WorkspaceProjection" ||
          base === "request-lifetime" ||
          base === "signed-request-runtime" ||
          base.startsWith("developer-request") ||
          edge.source.includes("diagnostics/") ||
          edge.bindings.some((binding) => /^run[A-Z]/.test(binding.importedName)) ||
          base === "workspace-ports"
        ) {
          violations.push(
            importViolation(
              file,
              edge.source,
              "request preparation crosses its pure boundary"
            )
          );
        }
      }
      for (const call of callOwnership(runnerNames, [file])) {
        violations.push(
          `${relativeWorkspace(file)}:${call.line} calls API runner ${call.name}`
        );
      }
    }
    expectNoViolations(violations);
  });
});
