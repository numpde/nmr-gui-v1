// Workspace assembles capabilities and consequences, while coordinators
// own asynchronous runner lifecycles.

import { describe, it } from "vitest";

import {
  allCallOwnership,
  expectNoViolations,
  inspector,
  runnerInventory
} from "./support";
import {
  formatWorkspaceShellViolation,
  workspaceShellViolations
} from "./shell-policy";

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
      "../result-viewer/result-viewer-loader.ts",
      "coordinators/analysis-result-read-coordinator.ts"
    ],
    runJobCancellation: ["coordinators/job-cancellation-coordinator.ts"],
    runJobDeletion: ["coordinators/job-deletion-coordinator.ts"],
    runJobStateUpdate: ["coordinators/job-state-update-coordinator.ts"],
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
      "../result-viewer/result-viewer-loader.ts",
      "coordinators/job-create-coordinator.ts",
      "coordinators/selected-job-read-coordinator.ts"
    ],
    runUploadDeletion: ["coordinators/upload-deletion-coordinator.ts"],
    runUploadCreate: ["coordinators/upload-transfer-coordinator.ts"],
    runUploadPublishCapability: ["coordinators/upload-transfer-coordinator.ts"],
    runUploadFinalize: ["coordinators/upload-transfer-coordinator.ts"],
    runUploadBytePublication: ["coordinators/upload-transfer-coordinator.ts"],
    runJobUploadSetRead: ["coordinators/job-upload-set-coordinator.ts"],
    runJobUploadSetReplace: ["coordinators/job-upload-set-coordinator.ts"],
    runUploadDescriptionUpdate: ["coordinators/upload-description-coordinator.ts"],
    runUploadDownloadAccess: ["coordinators/upload-download-coordinator.ts"],
    runUploadByteDownload: ["coordinators/upload-download-coordinator.ts"],
    runUploadRead: ["coordinators/selected-upload-read-coordinator.ts"],
    runUploadList: ["coordinators/upload-list-read-coordinator.ts"],
    runProjectList: ["coordinators/project-read-coordinator.ts"]
  });

describe("workspace shell architecture", () => {
  it("Workspace owns no asynchronous workflow lifecycle", () => {
    expectNoViolations(
      workspaceShellViolations().map((violation) =>
        formatWorkspaceShellViolation(violation)
      )
    );
  });

  it("API runners have exact owners", () => {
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
