import { vi } from "vitest";
import type { WorkspaceUpdatePorts } from "../../../src/features/workspace/workspace-update-policy";

/** Supply fake owner capabilities; composed tests override only the actual effect under test. */
export function workspaceUpdatePorts(overrides: Partial<WorkspaceUpdatePorts> = {}): WorkspaceUpdatePorts {
  return {
    readProjectScope: () => undefined, readSelectedJobTarget: () => undefined,
    resources: { attempts: { startWatch: vi.fn() }, results: { startWatch: vi.fn() } },
    reconcileUploadDirectory: vi.fn(), acceptUploadMetadata: vi.fn(),
    jobDirectory: { applyVerifiedJobSnapshot: vi.fn(), applyCommittedJobSelection: vi.fn(() => "unavailable-or-conflicted" as const),
      applyCancellationConsequence: vi.fn(), applyCommittedDeletion: vi.fn() },
    createdJobs: { automaticallyRead: false, read: vi.fn(() => false) },
    refreshUploadsAfterMutation: vi.fn(), refreshUploadsAfterDeletion: vi.fn(),
    readProjectSelection: () => undefined, readSelectedUpload: () => ({ status: "idle" }),
    deleteSelectedUpload: vi.fn(), captureUploadReadCancellation: () => vi.fn(), reportOutcome: vi.fn(),
    reconcileDeletedUploadMembership: vi.fn(),
    ...overrides
  };
}
