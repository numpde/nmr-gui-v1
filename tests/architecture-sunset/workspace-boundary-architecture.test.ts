// Future boundary contracts: browser effects, semantic controllers, and the
// control projection each have one explicit owner in the destination design.

import { basename } from "node:path";
import * as ts from "typescript";
import { describe, it } from "vitest";

import {
  CREDENTIAL_IMPORT_RUNTIME,
  COORDINATOR_ROOT,
  NMR_WORKSPACE,
  TAB_LOCAL_RECOVERY_GUARD,
  WORKSPACE_PROJECTION,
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
  runtimeImportOwners,
  workspaceFiles
} from "./workspace-architecture-support";
import {
  exportedCallableNames,
  exportedSurfaceNames,
  stronglyConnectedComponents
} from "./workspace-architecture-inspection";

const browserGlobalObjects = new Set(["globalThis", "self", "window"]);

function identifierIsCapabilityUse(node: ts.Identifier): boolean {
  const parent = node.parent;
  const globalObjectProperty =
    ts.isPropertyAccessExpression(parent) &&
    parent.name === node &&
    ts.isIdentifier(parent.expression) &&
    browserGlobalObjects.has(parent.expression.text);
  const propertyName =
    !globalObjectProperty &&
    ((ts.isPropertyAccessExpression(parent) && parent.name === node) ||
      ((ts.isPropertyAssignment(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isPropertyDeclaration(parent)) &&
        parent.name === node));
  const declaration =
    (ts.isVariableDeclaration(parent) && parent.name === node) ||
    (ts.isParameter(parent) && parent.name === node) ||
    (ts.isImportSpecifier(parent) && parent.name === node) ||
    (ts.isBindingElement(parent) && parent.name === node);
  return !propertyName && !declaration;
}

let capabilityAndStringOwners: ReadonlyMap<string, readonly string[]> | undefined;

function buildCapabilityAndStringOwners(): ReadonlyMap<string, readonly string[]> {
  if (capabilityAndStringOwners !== undefined) return capabilityAndStringOwners;
  const names = new Map<string, string[]>();
  const add = (name: string, file: string): void => {
    const owners = names.get(name) ?? [];
    owners.push(file);
    names.set(name, owners);
  };
  for (const file of appFiles) {
    const seen = new Set<string>();
    const visit = (node: ts.Node): void => {
      if (
        ts.isIdentifier(node) &&
        (node.text === "FileReader" ||
          node.text === "CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES" ||
          node.text === "clientSigningDocumentFitsByteLimit" ||
          node.text === "importClientSigningJson") &&
        identifierIsCapabilityUse(node)
      ) {
        seen.add(node.text);
      }
      if (
        ts.isElementAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        browserGlobalObjects.has(node.expression.text) &&
        node.argumentExpression !== undefined &&
        ts.isStringLiteral(node.argumentExpression) &&
        node.argumentExpression.text === "FileReader"
      ) {
        seen.add("FileReader");
      }
      if (ts.isStringLiteral(node) && node.text === "beforeunload") {
        seen.add("beforeunload");
      }
      ts.forEachChild(node, visit);
    };
    visit(appInspector.tree(file));
    for (const name of seen) add(name, file);
  }
  capabilityAndStringOwners = new Map(
    [...names].map(([name, owners]) => [name, Object.freeze([...owners].sort())])
  );
  return capabilityAndStringOwners;
}

function capabilityOwners(name: string): string[] {
  return [...(buildCapabilityAndStringOwners().get(name) ?? [])];
}

function importedNameOwners(name: string): string[] {
  return appFiles
    .filter((file) =>
      appInspector.imports(file).some((edge) =>
        edge.bindings.some((binding) =>
          !binding.typeOnly && binding.importedName === name
        )
      )
    )
    .sort();
}

function stringOwners(value: string): string[] {
  return [...(buildCapabilityAndStringOwners().get(value) ?? [])];
}

function panelModelConstructor(file: string): string {
  return basename(file, ".ts").replace(
    /-([a-z])/g,
    (_match, letter: string) => letter.toUpperCase()
  );
}

describe("workspace future boundary architecture", () => {
  it("sunset: browser credential effects have dedicated owners", () => {
    const violations: string[] = [];
    const exactOwners = new Map<string, readonly string[]>([
      ["FileReader", capabilityOwners("FileReader")],
      [
        "CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES",
        importedNameOwners("CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES")
      ],
      [
        "clientSigningDocumentFitsByteLimit",
        [...new Set(
          callOwnership(new Set(["clientSigningDocumentFitsByteLimit"]))
            .map((call) => call.owner)
        )].sort()
      ],
      [
        "importClientSigningJson",
        [...new Set(
          callOwnership(new Set(["importClientSigningJson"]))
            .map((call) => call.owner)
        )].sort()
      ]
    ]);
    for (const [capability, observed] of exactOwners) {
      if (JSON.stringify(observed) !== JSON.stringify([CREDENTIAL_IMPORT_RUNTIME])) {
        violations.push(
          `${capability} owners ${JSON.stringify(
            observed.map((owner) => relativeWorkspace(owner))
          )} do not equal ["${relativeWorkspace(CREDENTIAL_IMPORT_RUNTIME)}"]`
        );
      }
    }

    const beforeUnloadOwners = stringOwners("beforeunload");
    if (JSON.stringify(beforeUnloadOwners) !== JSON.stringify([TAB_LOCAL_RECOVERY_GUARD])) {
      violations.push(
        `beforeunload owners ${JSON.stringify(
          beforeUnloadOwners.map((owner) => relativeWorkspace(owner))
        )} do not equal ["${relativeWorkspace(TAB_LOCAL_RECOVERY_GUARD)}"]`
      );
    }

    for (const target of [CREDENTIAL_IMPORT_RUNTIME, TAB_LOCAL_RECOVERY_GUARD]) {
      const owners = runtimeImportOwners(target);
      if (JSON.stringify(owners) !== JSON.stringify([NMR_WORKSPACE])) {
        violations.push(
          `${relativeWorkspace(target)} runtime importers ${JSON.stringify(
            owners.map((owner) => relativeWorkspace(owner))
          )} do not equal ["NmrWorkspace.tsx"]`
        );
      }
    }
    expectNoViolations(violations);
  });

  it("sunset: semantic controllers expose no execution capability", () => {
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
          base === "WorkspaceProjection" ||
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

  it("sunset: WorkspaceProjection is the sole control projection owner", () => {
    const violations: string[] = [];
    for (const edge of inspector.imports(WORKSPACE_PROJECTION)) {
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
            WORKSPACE_PROJECTION,
            edge.source,
            "projection owns execution capability"
          )
        );
      }
    }

    const projectionOwners = runtimeImportOwners(WORKSPACE_PROJECTION);
    if (JSON.stringify(projectionOwners) !== JSON.stringify([NMR_WORKSPACE])) {
      violations.push(
        `WorkspaceProjection runtime importers ${JSON.stringify(
          projectionOwners.map((owner) => relativeWorkspace(owner))
        )} do not equal ["NmrWorkspace.tsx"]`
      );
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
      const expected = basename(model) === "signing-panel-model.ts"
        ? [NMR_WORKSPACE]
        : [WORKSPACE_PROJECTION];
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
    expectNoViolations(violations);
  });

  it("sunset: application runtime imports are acyclic", () => {
    const graph = appInspector.runtimeGraph(appFiles);
    const cycles = stronglyConnectedComponents(graph)
      .filter((component) =>
        component.length > 1 ||
        (component.length === 1 &&
          (graph.get(component[0] ?? "") ?? []).includes(component[0] ?? ""))
      )
      .map((component) =>
        component.map((file) => appInspector.relative(file)).join(" -> ")
      );
    expectNoViolations(cycles);
  });
});
