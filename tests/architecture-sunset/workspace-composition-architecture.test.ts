// Future composition contracts: NmrWorkspace assembles capabilities and
// consequences, while coordinators own asynchronous runner lifecycles.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";

import {
  WORKSPACE_ROOT,
  allCallOwnership,
  expectNoViolations,
  inspector,
  runnerInventory
} from "./workspace-architecture-support";
import {
  formatWorkspaceShellViolation,
  workspaceShellViolations
} from "./workspace-shell-violations";

const requiredOrchestrationOwners = Object.freeze([
  "coordinators/authentication-verification-coordinator.ts",
  "coordinators/directory-discovery-read-coordinator.ts",
  "coordinators/project-read-coordinator.ts",
  "coordinators/job-list-read-coordinator.ts",
  "coordinators/job-cancellation-coordinator.ts",
  "coordinators/job-deletion-coordinator.ts",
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
    runJobDeletion: ["coordinators/job-deletion-coordinator.ts"],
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

describe("workspace future composition architecture", () => {
  it("sunset: NmrWorkspace is a synchronous composition shell", () => {
    expectNoViolations(
      workspaceShellViolations().map((violation) =>
        formatWorkspaceShellViolation(violation)
      )
    );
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
