// Future effect contracts: context invalidation and runner effects have
// explicit topology owners rather than remaining distributed in the shell.

import * as ts from "typescript";
import { describe, it } from "vitest";

import {
  CONTEXT_TRANSITION,
  CONTEXT_TRANSITION_EXECUTOR,
  COORDINATOR_ROOT,
  NMR_WORKSPACE,
  REQUEST_LIFETIME,
  addNodeViolation,
  browserGlobalViolations,
  callOwnership,
  exists,
  expectNoViolations,
  hasLocalPortsContract,
  importBase,
  importViolation,
  inspector,
  isControllerHookImport,
  isCoordinatorFile,
  isPanelComponentImport,
  relativeWorkspace,
  runtimeImportOwners,
  workspaceFiles
} from "./workspace-architecture-support";
import {
  allFiles,
  identifierValues,
  isTypeScriptSource
} from "./workspace-architecture-inspection";

const expectedContextTransitions = Object.freeze([
  "analysis-kind-change",
  "credential-change",
  "job-change",
  "job-identity-conflict",
  "origin-change",
  "project-change"
] as const);

function stringUnionValues(
  file: string,
  declarationName: string
): string[] {
  const values: string[] = [];
  const collect = (type: ts.TypeNode): void => {
    if (ts.isUnionTypeNode(type)) {
      for (const member of type.types) collect(member);
    } else if (
      ts.isLiteralTypeNode(type) &&
      ts.isStringLiteral(type.literal)
    ) {
      values.push(type.literal.text);
    } else if (ts.isParenthesizedTypeNode(type)) {
      collect(type.type);
    }
  };
  for (const statement of inspector.tree(file).statements) {
    if (
      ts.isTypeAliasDeclaration(statement) &&
      statement.name.text === declarationName
    ) {
      collect(statement.type);
    }
  }
  return [...new Set(values)].sort();
}

function topologyMatrixProofs(file: string): Readonly<{
  featureEffects: boolean;
  requestEffects: boolean;
}> {
  let featureEffects = false;
  let requestEffects = false;
  const source = inspector.tree(file);
  const visit = (node: ts.Node): void => {
    if (ts.isSatisfiesExpression(node)) {
      const proof = node.type.getText(source);
      const transitionIndexed = proof.includes("WorkspaceContextTransition");
      if (
        transitionIndexed &&
        proof.includes("SignedRequestOwner") &&
        proof.includes("TransitionEffect")
      ) {
        requestEffects = true;
      }
      if (
        transitionIndexed &&
        proof.includes("WorkspaceFeatureRef") &&
        proof.includes("TransitionEffect")
      ) {
        featureEffects = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { featureEffects, requestEffects };
}

function signedRequestOwners(): ReadonlySet<string> {
  const values = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "SIGNED_REQUEST_OWNERS" &&
      node.initializer !== undefined
    ) {
      const collect = (candidate: ts.Node): void => {
        if (ts.isStringLiteral(candidate)) values.add(candidate.text);
        ts.forEachChild(candidate, collect);
      };
      collect(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(inspector.tree(REQUEST_LIFETIME));
  return values;
}

describe("workspace future invalidation and effect architecture", () => {
  it("sunset: context invalidation is topology-owned and exhaustive", () => {
    const violations: string[] = [];
    if (!exists(CONTEXT_TRANSITION)) {
      violations.push("workspace-context-transition.ts is missing");
    }
    if (!exists(CONTEXT_TRANSITION_EXECUTOR)) {
      violations.push("workspace-context-transition-executor.ts is missing");
    }
    if (exists(CONTEXT_TRANSITION)) {
      const observed = stringUnionValues(
        CONTEXT_TRANSITION,
        "WorkspaceContextTransition"
      );
      const expected = [...expectedContextTransitions].sort();
      if (JSON.stringify(observed) !== JSON.stringify(expected)) {
        violations.push(
          `WorkspaceContextTransition ${JSON.stringify(observed)} does not equal ${JSON.stringify(expected)}`
        );
      }
      const identifiers = identifierValues(inspector.tree(CONTEXT_TRANSITION));
      for (const required of [
        "SIGNED_REQUEST_OWNERS",
        "WORKSPACE_FEATURE_REFS",
        "TransitionEffect"
      ]) {
        if (!identifiers.has(required)) {
          violations.push(`workspace-context-transition.ts does not use ${required}`);
        }
      }
      const proofs = topologyMatrixProofs(CONTEXT_TRANSITION);
      if (!proofs.requestEffects) {
        violations.push(
          "workspace-context-transition.ts has no exhaustive request-owner effect matrix"
        );
      }
      if (!proofs.featureEffects) {
        violations.push(
          "workspace-context-transition.ts has no exhaustive feature effect matrix"
        );
      }
    }

    for (const call of callOwnership(
      new Set(["cancelMany", "reset", "resetForContext"]),
      workspaceFiles
    )) {
      if (call.owner === REQUEST_LIFETIME) continue;
      const controllerImplementation =
        /-controller\.ts$/.test(call.owner) &&
        !/\/use-[^/]+-controller\.ts$/.test(call.owner);
      const externalReset =
        (call.name === "reset" || call.name === "resetForContext") &&
        !controllerImplementation;
      if (
        call.owner !== CONTEXT_TRANSITION_EXECUTOR &&
        (call.name === "cancelMany" || externalReset)
      ) {
        violations.push(
          `${relativeWorkspace(call.owner)}:${call.line} calls ${call.name} outside the transition executor`
        );
      }
    }

    const ownerLiterals = signedRequestOwners();
    for (const file of workspaceFiles) {
      if (
        file === REQUEST_LIFETIME ||
        file === CONTEXT_TRANSITION ||
        file === CONTEXT_TRANSITION_EXECUTOR
      ) {
        continue;
      }
      const source = inspector.tree(file);
      const visit = (node: ts.Node): void => {
        if (
          ts.isArrayLiteralExpression(node) &&
          node.elements.filter((element) =>
            ts.isStringLiteral(element) && ownerLiterals.has(element.text)
          ).length > 1
        ) {
          addNodeViolation(
            violations,
            file,
            node,
            "contains a distributed signed-request-owner inventory"
          );
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expectNoViolations(violations);
  });

  it("sunset: coordinators are headless and narrowly capable", () => {
    const violations: string[] = [];
    const files = allFiles(COORDINATOR_ROOT).filter(isTypeScriptSource);
    for (const file of files) {
      const source = inspector.tree(file);
      if (isCoordinatorFile(file) && !hasLocalPortsContract(source)) {
        violations.push(`${relativeWorkspace(file)} declares no local *Ports contract`);
      }
      for (const broad of ["WorkspacePorts", "ControllerRegistry", "ServiceLocator"]) {
        if (identifierValues(source).has(broad)) {
          violations.push(`${relativeWorkspace(file)} uses ${broad}`);
        }
      }
      violations.push(...browserGlobalViolations(file));
      const visit = (node: ts.Node): void => {
        if (
          ts.isJsxElement(node) ||
          ts.isJsxSelfClosingElement(node) ||
          ts.isJsxFragment(node)
        ) {
          addNodeViolation(violations, file, node, "contains JSX");
        }
        ts.forEachChild(node, visit);
      };
      visit(source);

      for (const edge of inspector.imports(file)) {
        const base = importBase(edge.source);
        const importsAnotherCoordinator =
          edge.resolved !== null &&
          isCoordinatorFile(edge.resolved) &&
          edge.resolved !== file;
        if (
          edge.source === "react" ||
          isPanelComponentImport(edge.source) ||
          base.endsWith("-panel-model") ||
          base === "WorkspaceProjection" ||
          base === "NmrWorkspace" ||
          isControllerHookImport(edge.source) ||
          base === "workspace-ports" ||
          importsAnotherCoordinator
        ) {
          violations.push(
            importViolation(file, edge.source, "coordinator crosses its headless boundary")
          );
        }
      }

      if (isCoordinatorFile(file)) {
        const owners = runtimeImportOwners(file);
        if (JSON.stringify(owners) !== JSON.stringify([NMR_WORKSPACE])) {
          violations.push(
            `${relativeWorkspace(file)} runtime importers ${JSON.stringify(
              owners.map((owner) => relativeWorkspace(owner))
            )} do not equal ["NmrWorkspace.tsx"]`
          );
        }
      }
    }
    expectNoViolations(violations);
  });
});
