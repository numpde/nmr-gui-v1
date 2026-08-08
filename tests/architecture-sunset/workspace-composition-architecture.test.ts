// Future composition contracts: NmrWorkspace assembles capabilities and
// consequences, while coordinators own asynchronous runner lifecycles.

import { existsSync } from "node:fs";
import { join } from "node:path";
import * as ts from "typescript";
import { describe, it } from "vitest";

import {
  NMR_WORKSPACE,
  WORKSPACE_ROOT,
  addNodeViolation,
  allCallOwnership,
  expectNoViolations,
  inspector,
  isAsyncFunction,
  runnerInventory
} from "./workspace-architecture-support";

const requiredOrchestrationOwners = Object.freeze([
  "coordinators/authentication-verification-coordinator.ts",
  "coordinators/directory-discovery-read-coordinator.ts",
  "coordinators/project-read-coordinator.ts",
  "coordinators/job-list-read-coordinator.ts",
  "coordinators/job-cancellation-coordinator.ts",
  "coordinators/job-create-coordinator.ts",
  "coordinators/job-description-update-coordinator.ts",
  "coordinators/analysis-result-read-coordinator.ts",
  "coordinators/execution-attempt-read-coordinator.ts",
  "coordinators/job-provider-selection-coordinator.ts",
  "coordinators/selected-job-read-coordinator.ts",
  "credential-import-runtime.ts",
  "use-tab-local-recovery-guard.ts",
  "workspace-context-transition-executor.ts",
  "workspace-context-transition.ts"
] as const);

const expectedRunnerOwners: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    runAnalysisKindList: ["coordinators/directory-discovery-read-coordinator.ts"],
    runAnalysisProviderList: ["coordinators/directory-discovery-read-coordinator.ts"],
    runAuthenticationVerification: [
      "coordinators/authentication-verification-coordinator.ts"
    ],
    runJobAnalysisResultList: [
      "coordinators/analysis-result-read-coordinator.ts"
    ],
    runJobAnalysisResultRead: [
      "coordinators/analysis-result-read-coordinator.ts"
    ],
    runJobCancellation: ["coordinators/job-cancellation-coordinator.ts"],
    runJobCreate: ["coordinators/job-create-coordinator.ts"],
    runJobDescriptionUpdate: [
      "coordinators/job-description-update-coordinator.ts"
    ],
    runJobExecutionAttemptList: [
      "coordinators/execution-attempt-read-coordinator.ts"
    ],
    runJobList: ["coordinators/job-list-read-coordinator.ts"],
    runJobProviderSelectionRead: [
      "coordinators/job-provider-selection-coordinator.ts"
    ],
    runJobProviderSelectionUpdate: [
      "coordinators/job-provider-selection-coordinator.ts"
    ],
    runJobRead: [
      "coordinators/job-create-coordinator.ts",
      "coordinators/selected-job-read-coordinator.ts"
    ],
    runProjectList: ["coordinators/project-read-coordinator.ts"]
  });

const forbiddenShellOwners = new Set([
  "signedRequests",
  "useSignedRequestRuntime",
  "signedRequestPreparer",
  "createSignedRequestPreparer"
]);

describe("workspace future composition architecture", () => {
  it("sunset: NmrWorkspace is a synchronous composition shell", () => {
    const violations: string[] = [];
    const runners = new Set(runnerInventory());
    const source = inspector.tree(NMR_WORKSPACE);
    const visit = (node: ts.Node): void => {
      if (ts.isAwaitExpression(node)) {
        addNodeViolation(violations, NMR_WORKSPACE, node, "contains await");
      }
      if (isAsyncFunction(node)) {
        addNodeViolation(
          violations,
          NMR_WORKSPACE,
          node,
          "contains an async function"
        );
      }
      if (ts.isTryStatement(node)) {
        addNodeViolation(
          violations,
          NMR_WORKSPACE,
          node,
          "owns a try/catch request lifecycle"
        );
      }
      if (
        ts.isIdentifier(node) &&
        (node.text === "FileReader" || node.text === "BeforeUnloadEvent")
      ) {
        addNodeViolation(
          violations,
          NMR_WORKSPACE,
          node,
          `owns ${node.text}`
        );
      }
      if (ts.isStringLiteral(node) && node.text === "beforeunload") {
        addNodeViolation(
          violations,
          NMR_WORKSPACE,
          node,
          "owns beforeunload"
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(source);

    for (const call of allCallOwnership([NMR_WORKSPACE])) {
      if (runners.has(call.name)) {
        violations.push(
          `NmrWorkspace.tsx:${call.line} calls API runner ${call.name}`
        );
      }
      if (
        (call.ownerExpression !== null &&
          forbiddenShellOwners.has(call.ownerExpression)) ||
        (call.ownerExpression !== null &&
          /Controller/.test(call.ownerExpression))
      ) {
        violations.push(
          `NmrWorkspace.tsx:${call.line} invokes ${
            call.ownerExpression
          }.${call.name}`
        );
      }
      if (/^build[A-Z].*(?:Url|Body)$/.test(call.name)) {
        violations.push(
          `NmrWorkspace.tsx:${call.line} constructs an API request via ${call.name}`
        );
      }
      if (
        call.name === "developerRequestSnapshot" ||
        call.name === "freezeDeveloperSnapshot" ||
        /^developerSnapshot/.test(call.name)
      ) {
        violations.push(
          `NmrWorkspace.tsx:${call.line} constructs developer evidence via ${call.name}`
        );
      }
    }
    expectNoViolations(violations);
  });

  it("sunset: required workspace orchestration owners exist", () => {
    const missing = requiredOrchestrationOwners.filter(
      (relativePath) => !existsSync(join(WORKSPACE_ROOT, relativePath))
    );
    expectNoViolations(missing.map((owner) => `missing destination owner ${owner}`));
  });

  it("sunset: every API runner has exact coordinator ownership", () => {
    const violations: string[] = [];
    const actualInventory = runnerInventory();
    const expectedInventory = Object.keys(expectedRunnerOwners).sort();
    if (JSON.stringify(actualInventory) !== JSON.stringify(expectedInventory)) {
      violations.push(
        `WorkspacePorts runner inventory ${JSON.stringify(actualInventory)} does not equal ${JSON.stringify(expectedInventory)}`
      );
    }
    const calls = allCallOwnership().filter((call) =>
      actualInventory.includes(call.name)
    );
    for (const runner of expectedInventory) {
      const observed = [...new Set(
        calls
          .filter((call) => call.name === runner)
          .map((call) => inspector.relative(call.owner))
      )].sort();
      const expected = [...(expectedRunnerOwners[runner] ?? [])].sort();
      if (JSON.stringify(observed) !== JSON.stringify(expected)) {
        violations.push(
          `${runner} owners ${JSON.stringify(observed)} do not equal ${JSON.stringify(expected)}`
        );
      }
    }
    expectNoViolations(violations);
  });
});
