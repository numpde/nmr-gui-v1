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

const ORIGIN_A = "https://api.example.test";
const ORIGIN_B = "https://next-api.example.test";
const JOB_REF = requireJobRef("race fixture Job reference", "job:first");
const PROJECT_REF = projectRef("project:alpha");
const FINGERPRINT = requireSha256Fingerprint(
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
    const signing = deferred<void>();
    let signingReturned = false;
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobList = successfulJobList();
    const runJobDeletion = vi.fn(
      async (_request: SignedJobDeletionRequest): Promise<JobDeletionResult> =>
        ({ status: "committed", httpStatus: 204 })
    );
    const ports = { signSigningMaterial, runJobList, runJobDeletion };
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={{ nmrApiOrigin: ORIGIN_A }} workspacePorts={ports} />
    );
    await selectDeletionTarget(user);
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signing.promise;
      const signed = await signRfc9421SigningMaterial(credential, material);
      signingReturned = true;
      return signed;
    });
    await confirmDeletion(user);
    expect(await screen.findByText("Preparing Job deletion.")).toBeTruthy();

    rerender(
      <NmrWorkspace runtimeConfig={{ nmrApiOrigin: ORIGIN_B }} workspacePorts={ports} />
    );
    await act(async () => signing.resolve());
    await waitFor(() => expect(signingReturned).toBe(true));

    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(developerRequestSnapshot("job-deletion")).toBeUndefined();
    expect(screen.queryByRole("button", { name: "Retry same deletion" })).toBeNull();
    expect(screen.queryByText(/may have been deleted/i)).toBeNull();
    expect(screen.queryByText("Job deleted.")).toBeNull();
  });

  it("retains deletion uncertainty when the API origin changes after handoff", async () => {
    const user = userEvent.setup();
    const deletion = deferred<JobDeletionResult>();
    let deletionSignal: AbortSignal | undefined;
    const runJobList = successfulJobList();
    const runJobDeletion = vi.fn((request: SignedJobDeletionRequest) => {
      deletionSignal = request.signal;
      return deletion.promise;
    });
    const ports = { runJobList, runJobDeletion };
    const { rerender } = render(
      <NmrWorkspace runtimeConfig={{ nmrApiOrigin: ORIGIN_A }} workspacePorts={ports} />
    );
    await selectDeletionTarget(user);
    await confirmDeletion(user);
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    expect(await screen.findByText("Waiting for the Job deletion response.")).toBeTruthy();

    rerender(
      <NmrWorkspace runtimeConfig={{ nmrApiOrigin: ORIGIN_B }} workspacePorts={ports} />
    );

    expect(deletionSignal?.aborted).toBe(true);
    const deletionPanel = await screen.findByRole("region", { name: "Job deletion" });
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "The Job may have been deleted before the API origin changed."
    );
    expect(within(deletionPanel).getByRole("button", {
      name: "Retry same deletion"
    })).toBeTruthy();
    const stoppedEvidence = developerRequestSnapshot("job-deletion");
    expect(stoppedEvidence?.outcome).toMatchObject({ cause: "stopped-waiting" });
    expect(stoppedEvidence?.headers).toMatchObject({
      "Signature-Input": "[redacted]",
      Signature: "[redacted]"
    });
    const serializedEvidence = JSON.stringify(stoppedEvidence);
    expect(serializedEvidence).not.toContain(JOB_REF);
    expect(serializedEvidence).not.toContain(CLIENT_SIGNING_CREDENTIAL_ID);

    await act(async () => deletion.resolve({ status: "committed", httpStatus: 204 }));

    expect(runJobDeletion).toHaveBeenCalledOnce();
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "The Job may have been deleted before the API origin changed."
    );
    expect(screen.queryByText("Job deleted.")).toBeNull();
    expect(developerRequestSnapshot("job-deletion")).toEqual(stoppedEvidence);
  });

  it("locks credential, Project, and Job selection throughout deletion uncertainty", async () => {
    const user = userEvent.setup();
    const signing = deferred<void>();
    const deletion = deferred<JobDeletionResult>();
    let deletionSignal: AbortSignal | undefined;
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobDeletion = vi.fn((request: SignedJobDeletionRequest) => {
      deletionSignal = request.signal;
      return deletion.promise;
    });
    render(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: ORIGIN_A }}
      workspacePorts={{
        signSigningMaterial,
        runJobList: successfulJobList([
          jobItem(),
          jobItem("job:second")
        ]),
        runJobDeletion
      }}
    />);
    await selectDeletionTarget(user);
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signing.promise;
      return signRfc9421SigningMaterial(credential, material);
    });
    await confirmDeletion(user);
    await screen.findByText("Preparing Job deletion.");
    expectContextCommandsLocked();

    await act(async () => signing.resolve());
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    expect(await screen.findByText("Waiting for the Job deletion response."))
      .toBeTruthy();
    expect(deletionSignal?.aborted).toBe(false);
    expectContextCommandsLocked();

    await user.click(screen.getByRole("button", { name: "Stop waiting" }));
    const deletionPanel = await screen.findByRole("region", {
      name: "Job deletion"
    });
    expect(within(deletionPanel).getByRole("alert").textContent).toContain(
      "Stopped waiting. The Job deletion may already have committed."
    );
    expect(within(deletionPanel).getByRole("button", {
      name: "Retry same deletion"
    })).toBeTruthy();
    expect(deletionSignal?.aborted).toBe(true);
    expectContextCommandsLocked();
  });

  it("does not hand off deletion when unmounted during signing", async () => {
    const user = userEvent.setup();
    const signing = deferred<void>();
    let signingReturned = false;
    const signSigningMaterial = vi.fn(signRfc9421SigningMaterial);
    const runJobList = successfulJobList();
    const runJobDeletion = vi.fn(
      async (_request: SignedJobDeletionRequest): Promise<JobDeletionResult> =>
        ({ status: "committed", httpStatus: 204 })
    );
    const { unmount } = render(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: ORIGIN_A }}
      workspacePorts={{ signSigningMaterial, runJobList, runJobDeletion }}
    />);
    await selectDeletionTarget(user);
    signSigningMaterial.mockImplementationOnce(async (credential, material) => {
      await signing.promise;
      const signed = await signRfc9421SigningMaterial(credential, material);
      signingReturned = true;
      return signed;
    });
    await confirmDeletion(user);
    await screen.findByText("Preparing Job deletion.");
    const jobListCalls = runJobList.mock.calls.length;

    unmount();
    await act(async () => signing.resolve());
    await waitFor(() => expect(signingReturned).toBe(true));

    expect(runJobDeletion).not.toHaveBeenCalled();
    expect(runJobList).toHaveBeenCalledTimes(jobListCalls);
  });

  it("aborts handed-off deletion and ignores its completion after unmount", async () => {
    const user = userEvent.setup();
    const deletion = deferred<JobDeletionResult>();
    let deletionSignal: AbortSignal | undefined;
    const runJobList = successfulJobList();
    const runJobDeletion = vi.fn((request: SignedJobDeletionRequest) => {
      deletionSignal = request.signal;
      return deletion.promise;
    });
    const { unmount } = render(<NmrWorkspace
      runtimeConfig={{ nmrApiOrigin: ORIGIN_A }}
      workspacePorts={{ runJobList, runJobDeletion }}
    />);
    await selectDeletionTarget(user);
    await confirmDeletion(user);
    await waitFor(() => expect(runJobDeletion).toHaveBeenCalledOnce());
    expect(deletionSignal?.aborted).toBe(false);
    const jobListCalls = runJobList.mock.calls.length;

    unmount();
    expect(deletionSignal?.aborted).toBe(true);
    await act(async () => deletion.resolve({ status: "committed", httpStatus: 204 }));

    expect(runJobDeletion).toHaveBeenCalledOnce();
    expect(runJobList).toHaveBeenCalledTimes(jobListCalls);
  });

});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function successfulJobList(jobs: JobListItem[] = [jobItem()]) {
  return vi.fn(async (): Promise<JobListResult> => jobListResult(jobs));
}

function jobListResult(jobs: JobListItem[]): JobListResult {
  return {
    status: "success",
    httpStatus: 200,
    response: {
      schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
      projectRef: PROJECT_REF,
      jobs,
      nextCursor: null
    }
  };
}

function jobItem(jobRef = "job:first"): JobListItem {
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
    projectRef: PROJECT_REF,
    requestFingerprint: FINGERPRINT,
    specificationFingerprint: FINGERPRINT,
    state: "open"
  };
}

async function selectDeletionTarget(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText("Credential JSON"));
  await user.paste(CLIENT_SIGNING_JSON);
  await waitFor(() => expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy());
  await user.click(screen.getByRole("button", { name: "Refresh projects" }));
  await user.selectOptions(await screen.findByLabelText("Project"), PROJECT_REF);
  await waitFor(() => expect(screen.getByLabelText("Analysis kind")).toBeTruthy());
  await user.click(await within(screen.getByRole("region", { name: "Job list" }))
    .findByRole("radio", { name: /job:first/ }));
}

async function confirmDeletion(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Delete Job" }));
  await user.click(screen.getByRole("button", { name: "Delete Job?" }));
}

function expectContextCommandsLocked() {
  expect((screen.getByRole("button", { name: "Replace" }) as HTMLButtonElement).disabled)
    .toBe(true);
  expect((screen.getByRole("button", { name: "Forget" }) as HTMLButtonElement).disabled)
    .toBe(true);
  expect((screen.getByLabelText("Project") as HTMLSelectElement).disabled).toBe(true);
  expect((within(screen.getByRole("region", { name: "Job list" })).getByRole(
    "radio",
    { name: /job:second/ }
  ) as HTMLInputElement).disabled).toBe(true);
}

function developerRequestSnapshot(owner: string) {
  for (const field of [
    screen.queryByLabelText("Request and response details"),
    ...screen.queryAllByLabelText(/Earlier request and response details/)
  ]) {
    if (field === null) continue;
    const snapshot = JSON.parse((field as HTMLTextAreaElement).value);
    if (snapshot.owner === owner) return snapshot;
  }
  return undefined;
}
