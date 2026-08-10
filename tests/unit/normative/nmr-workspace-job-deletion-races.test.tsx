// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireJobDescription } from "../../../src/api/job-description";
import type {
  JobDeletionResult,
  SignedJobDeletionRequest
} from "../../../src/api/job-deletion";
import { requireJobRef } from "../../../src/api/job-ref";
import type {
  JobListItem,
  JobListResult
} from "../../../src/api/job-list";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  signRfc9421SigningMaterial
} from "../../../src/auth/rfc9421-signing";
import {
  CLIENT_SIGNING_CREDENTIAL_ID,
  CLIENT_SIGNING_JSON
} from "../helpers/client-signing-credential";
import {
  analysisKindRef,
  projectRef
} from "../helpers/public-api-refs";
import { NmrWorkspace } from "../helpers/workspace-ports";

const INITIAL_API_ORIGIN = "https://api.example.test";
const REPLACEMENT_API_ORIGIN = "https://next-api.example.test";
const SELECTED_JOB_REF = requireJobRef("race fixture Job reference", "job:first");
const SELECTED_PROJECT_REF = projectRef("project:alpha");
const FIXTURE_FINGERPRINT = requireSha256Fingerprint(
  "race fixture fingerprint",
  `sha256:${"a".repeat(64)}`
);

describe("NMR workspace Job-deletion ownership races", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("does not send deletion when the API origin changes during signing", async () => {
    const user = userEvent.setup();
    const signingGate = deferred<void>();
    let signingCompleted = false;
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobList = successfulJobListRunner();
    const runJobDeletion = vi.fn(
      async (_request: SignedJobDeletionRequest): Promise<JobDeletionResult> =>
        ({ status: "committed", httpStatus: 204 })
    );
    const workspacePorts = { signSigningMaterial, runJobList, runJobDeletion };
    const { rerender } = render(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: INITIAL_API_ORIGIN }}
        workspacePorts={workspacePorts}
      />
    );
    await establishReadyDeletionTarget(user);
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signingGate.promise;
      const signed = await signRfc9421SigningMaterial(credential, material);
      signingCompleted = true;
      return signed;
    });
    await confirmSelectedJobDeletion(user);
    await screen.findByText("Preparing Job deletion.");

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: REPLACEMENT_API_ORIGIN }}
        workspacePorts={workspacePorts}
      />
    );
    await act(async () => signingGate.resolve());
    await waitFor(() => expect(signingCompleted).toBe(true));

    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(jobDeletionRequestSnapshot()).toBeUndefined();
    expect(screen.queryByRole("button", { name: "Retry same deletion" })).toBeNull();
    expect(screen.queryByText(/may have been deleted/i)).toBeNull();
    expect(screen.queryByText("Job deleted.")).toBeNull();
  });

  it("retains deletion uncertainty when the API origin changes after handoff", async () => {
    const user = userEvent.setup();
    const pendingDeletionResult = deferred<JobDeletionResult>();
    let deletionRequestSignal: AbortSignal | undefined;
    const runJobList = successfulJobListRunner();
    const runJobDeletion = vi.fn((request: SignedJobDeletionRequest) => {
      deletionRequestSignal = request.signal;
      return pendingDeletionResult.promise;
    });
    const workspacePorts = { runJobList, runJobDeletion };
    const { rerender } = render(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: INITIAL_API_ORIGIN }}
        workspacePorts={workspacePorts}
      />
    );
    await establishReadyDeletionTarget(user);
    await confirmSelectedJobDeletion(user);
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    await screen.findByText("Waiting for the Job deletion response.");

    rerender(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: REPLACEMENT_API_ORIGIN }}
        workspacePorts={workspacePorts}
      />
    );

    expect(deletionRequestSignal?.aborted).toBe(true);
    const deletionPanel = await screen.findByRole("region", { name: "Job deletion" });
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "The Job may have been deleted before the API origin changed."
    );
    within(deletionPanel).getByRole("button", { name: "Retry same deletion" });
    const stoppedWaitingEvidence = jobDeletionRequestSnapshot();
    expect(stoppedWaitingEvidence?.outcome).toMatchObject({
      cause: "stopped-waiting"
    });
    expect(stoppedWaitingEvidence?.headers).toMatchObject({
      "Signature-Input": "[redacted]",
      Signature: "[redacted]"
    });
    const serializedEvidence = JSON.stringify(stoppedWaitingEvidence);
    expect(serializedEvidence).not.toContain(SELECTED_JOB_REF);
    expect(serializedEvidence).not.toContain(CLIENT_SIGNING_CREDENTIAL_ID);

    await act(async () => pendingDeletionResult.resolve({
      status: "committed",
      httpStatus: 204
    }));

    expect(runJobDeletion).toHaveBeenCalledOnce();
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "The Job may have been deleted before the API origin changed."
    );
    expect(screen.queryByText("Job deleted.")).toBeNull();
    expect(jobDeletionRequestSnapshot()).toEqual(stoppedWaitingEvidence);
  });

  it("locks credential, Project, and Job selection throughout deletion uncertainty", async () => {
    const user = userEvent.setup();
    const signingGate = deferred<void>();
    const pendingDeletionResult = deferred<JobDeletionResult>();
    let deletionRequestSignal: AbortSignal | undefined;
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobDeletion = vi.fn((request: SignedJobDeletionRequest) => {
      deletionRequestSignal = request.signal;
      return pendingDeletionResult.promise;
    });
    render(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: INITIAL_API_ORIGIN }}
        workspacePorts={{
          signSigningMaterial,
          runJobList: successfulJobListRunner([
            openJob(),
            openJob("job:second")
          ]),
          runJobDeletion
        }}
      />
    );
    await establishReadyDeletionTarget(user);
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signingGate.promise;
      return signRfc9421SigningMaterial(credential, material);
    });
    await confirmSelectedJobDeletion(user);
    await screen.findByText("Preparing Job deletion.");
    expectDeletionContextCommandsLocked();

    await act(async () => signingGate.resolve());
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    await screen.findByText("Waiting for the Job deletion response.");
    expect(deletionRequestSignal?.aborted).toBe(false);
    expectDeletionContextCommandsLocked();

    await user.click(screen.getByRole("button", { name: "Stop waiting" }));
    const deletionPanel = await screen.findByRole("region", {
      name: "Job deletion"
    });
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "Stopped waiting. The Job deletion may already have committed."
    );
    within(deletionPanel).getByRole("button", { name: "Retry same deletion" });
    expect(deletionRequestSignal?.aborted).toBe(true);
    expectDeletionContextCommandsLocked();
  });

  it("does not hand off deletion when unmounted during signing", async () => {
    const user = userEvent.setup();
    const signingGate = deferred<void>();
    let signingCompleted = false;
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobList = successfulJobListRunner();
    const runJobDeletion = vi.fn(
      async (_request: SignedJobDeletionRequest): Promise<JobDeletionResult> =>
        ({ status: "committed", httpStatus: 204 })
    );
    const { unmount } = render(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: INITIAL_API_ORIGIN }}
        workspacePorts={{ signSigningMaterial, runJobList, runJobDeletion }}
      />
    );
    await establishReadyDeletionTarget(user);
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signingGate.promise;
      const signed = await signRfc9421SigningMaterial(credential, material);
      signingCompleted = true;
      return signed;
    });
    await confirmSelectedJobDeletion(user);
    await screen.findByText("Preparing Job deletion.");
    const jobListCallCountBeforeUnmount = runJobList.mock.calls.length;

    unmount();
    await act(async () => signingGate.resolve());
    await waitFor(() => expect(signingCompleted).toBe(true));

    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(runJobList).toHaveBeenCalledTimes(jobListCallCountBeforeUnmount);
  });

  it("aborts handed-off deletion and ignores its completion after unmount", async () => {
    const user = userEvent.setup();
    const pendingDeletionResult = deferred<JobDeletionResult>();
    let deletionRequestSignal: AbortSignal | undefined;
    const runJobList = successfulJobListRunner();
    const runJobDeletion = vi.fn((request: SignedJobDeletionRequest) => {
      deletionRequestSignal = request.signal;
      return pendingDeletionResult.promise;
    });
    const { unmount } = render(
      <NmrWorkspace
        runtimeConfig={{ nmrApiOrigin: INITIAL_API_ORIGIN }}
        workspacePorts={{ runJobList, runJobDeletion }}
      />
    );
    await establishReadyDeletionTarget(user);
    await confirmSelectedJobDeletion(user);
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    expect(deletionRequestSignal?.aborted).toBe(false);
    const jobListCallCountBeforeUnmount = runJobList.mock.calls.length;

    unmount();
    expect(deletionRequestSignal?.aborted).toBe(true);
    await act(async () => pendingDeletionResult.resolve({
      status: "committed",
      httpStatus: 204
    }));

    expect(runJobDeletion).toHaveBeenCalledOnce();
    expect(runJobList).toHaveBeenCalledTimes(jobListCallCountBeforeUnmount);
  });
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function successfulJobListRunner(jobs: JobListItem[] = [openJob()]) {
  return vi.fn(async (): Promise<JobListResult> => successfulJobListResult(jobs));
}

function successfulJobListResult(jobs: JobListItem[]): JobListResult {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
      projectRef: SELECTED_PROJECT_REF,
      jobs,
      nextCursor: null
    }
  };
}

function openJob(jobRef = "job:first"): JobListItem {
  return {
    submitterRef: requirePrincipalRef("race fixture principal", "principal:one"),
    analysisKindRef: analysisKindRef("nmr"),
    createdAt: "2026-08-11T09:00:00Z",
    description: requireJobDescription(
      "race fixture description",
      "Deletion race fixture"
    ),
    jobRef: requireJobRef("race fixture Job reference", jobRef),
    operationRef: requireOperationRef(
      "race fixture operation",
      `operation:${jobRef}`
    ),
    projectRef: SELECTED_PROJECT_REF,
    requestFingerprint: FIXTURE_FINGERPRINT,
    specificationFingerprint: FIXTURE_FINGERPRINT,
    state: "open"
  };
}

async function establishReadyDeletionTarget(
  user: ReturnType<typeof userEvent.setup>
) {
  await user.click(screen.getByLabelText("Credential JSON"));
  await user.paste(CLIENT_SIGNING_JSON);
  await waitFor(() => screen.getByRole("button", { name: "Replace" }));
  await user.click(screen.getByRole("button", { name: "Refresh projects" }));
  await user.selectOptions(
    await screen.findByLabelText("Project"),
    SELECTED_PROJECT_REF
  );
  await waitFor(() => screen.getByLabelText("Analysis kind"));
  await user.click(await within(screen.getByRole("region", { name: "Job list" }))
    .findByRole("radio", { name: /job:first/ }));
}

async function confirmSelectedJobDeletion(
  user: ReturnType<typeof userEvent.setup>
) {
  await user.click(screen.getByRole("button", { name: "Delete Job" }));
  await user.click(screen.getByRole("button", { name: "Delete Job?" }));
}

function expectDeletionContextCommandsLocked() {
  const replaceCredential = screen.getByRole("button", {
    name: "Replace"
  }) as HTMLButtonElement;
  const forgetCredential = screen.getByRole("button", {
    name: "Forget"
  }) as HTMLButtonElement;
  const projectSelection = screen.getByLabelText("Project") as HTMLSelectElement;
  const alternateJobSelection = within(
    screen.getByRole("region", { name: "Job list" })
  ).getByRole("radio", { name: /job:second/ }) as HTMLInputElement;

  expect(replaceCredential.disabled).toBe(true);
  expect(forgetCredential.disabled).toBe(true);
  expect(projectSelection.disabled).toBe(true);
  expect(alternateJobSelection.disabled).toBe(true);
}

function jobDeletionRequestSnapshot() {
  for (const field of [
    screen.queryByLabelText("Request and response details"),
    ...screen.queryAllByLabelText(/Earlier request and response details/)
  ]) {
    if (field === null) continue;
    const snapshot = JSON.parse((field as HTMLTextAreaElement).value);
    if (snapshot.owner === "job-deletion") return snapshot;
  }
  return undefined;
}
