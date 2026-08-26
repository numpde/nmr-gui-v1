// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID, JOB_READ_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { JobAnalysisResultReadSuccess } from "../../../src/api/job-analysis-result-read";
import type { JobReadSuccess } from "../../../src/api/job-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { ResultViewer } from "../../../src/features/result-viewer/ResultViewer";
import type { ResultViewerPorts, ViewerResource } from "../../../src/features/result-viewer/result-viewer-loader";
import type { ResultViewerRoute } from "../../../src/features/result-viewer/result-viewer-route";
import { jobSnapshot } from "../helpers/job-snapshot";
import { testCanonicalBase64 } from "../helpers/canonical-base64";
import { credentialRef } from "../helpers/client-signing-credential";
import { testJobSpecification } from "../helpers/job-specification";
import {
  analysisResultRef,
  executionAttemptRef
} from "../helpers/public-api-refs";
import { testResultSchemaId } from "../helpers/result-schema-id";

const prepareResultViewerReads = vi.hoisted(() => vi.fn());
vi.mock(
  "../../../src/features/result-viewer/result-viewer-loader",
  async (importOriginal) => ({
    ...await importOriginal<typeof import(
      "../../../src/features/result-viewer/result-viewer-loader"
    )>(),
    prepareResultViewerReads
  })
);

const route: ResultViewerRoute = {
  jobRef: requireJobRef("test Job reference", "job:one"),
  analysisResultRef: analysisResultRef(
    `analysis_result:sha256:${"a".repeat(64)}`
  ),
  credentialRef: credentialRef("credential:user:test-user:initial")
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  prepareResultViewerReads.mockReset();
});

describe("ResultViewer", () => {
  it("retains live Job colors while the result read is pending", async () => {
    let finishResult!: (result: ResultResource) => void;
    const pendingResult = new Promise<ResultResource>((resolve) => {
      finishResult = resolve;
    });
    prepareResultViewerReads.mockResolvedValue({
      status: "ready",
      readJob: vi.fn(async () => successfulJobResource()),
      readResult: vi.fn(() => pendingResult)
    });
    const view = render(
      <ResultViewer
        route={route}
        runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }}
        ports={{} as ResultViewerPorts}
      />
    );

    const jobDetails = await screen.findByRole("region", {
      name: "Job details"
    });
    expect(within(jobDetails).getByText("Test Job")).toBeTruthy();
    expect(within(jobDetails).getAllByRole("term").map((term) =>
      term.textContent
    )).toEqual(["State", "Analysis", "Reference", "Created"]);
    expect(within(jobDetails).getByText("Open")).toBeTruthy();
    const initialHue = jobDetails.style.getPropertyValue(
      "--identity-color-hue"
    );
    expect(initialHue).not.toBe("");
    const colorKeyControl = screen.getByRole("slider", {
      name: "Card color key"
    });
    expect(colorKeyControl.getAttribute("aria-valuenow")).toBe("0");
    expect(within(jobDetails).queryByRole("button", {
      name: "Copy Job reference"
    })).toBeNull();
    const analysisInput = screen.getByRole("region", {
      name: "Analysis input"
    });
    expect(within(analysisInput).getByText("Reference analysis input")).toBeTruthy();
    expect(analysisInput.style.getPropertyValue("--identity-color-hue"))
      .toBe(jobDetails.style.getPropertyValue("--identity-color-hue"));
    fireEvent.wheel(colorKeyControl, { deltaY: 1 });
    await waitFor(() => {
      expect(colorKeyControl.getAttribute("aria-valuenow")).toBe("4");
    });
    const changedHue = jobDetails.style.getPropertyValue(
      "--identity-color-hue"
    );
    expect(changedHue).not.toBe(initialHue);
    expect(analysisInput.style.getPropertyValue("--identity-color-hue"))
      .toBe(changedHue);

    view.unmount();
    render(
      <ResultViewer
        route={route}
        runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }}
        ports={{} as ResultViewerPorts}
      />
    );
    const restoredJobDetails = await screen.findByRole("region", {
      name: "Job details"
    });
    expect(screen.getByRole("slider", {
      name: "Card color key"
    }).getAttribute("aria-valuenow")).toBe("4");
    expect(restoredJobDetails.style.getPropertyValue("--identity-color-hue"))
      .toBe(changedHue);
    expect(screen.getByRole("status", { name: "Loading result" })).toBeTruthy();
    finishResult(successfulResultResource());
    expect(await screen.findByText("hello")).toBeTruthy();
  });

  it("retains a successful result while retrying failed Job details", async () => {
    let finishRetry!: (result: JobResource) => void;
    const retry = new Promise<JobResource>((resolve) => {
      finishRetry = resolve;
    });
    const firstResultRead = vi.fn(async () => successfulResultResource());
    const retryResultRead = vi.fn(async () => successfulResultResource());
    prepareResultViewerReads
      .mockResolvedValueOnce({
        status: "ready",
        readJob: vi.fn(async () => ({
          status: "error",
          message: "Job details unavailable."
        })),
        readResult: firstResultRead
      })
      .mockResolvedValueOnce({
        status: "ready",
        readJob: vi.fn(() => retry),
        readResult: retryResultRead
      });
    const user = userEvent.setup();
    render(
      <ResultViewer
        route={route}
        runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }}
        ports={{} as ResultViewerPorts}
      />
    );

    expect(await screen.findByText("hello")).toBeTruthy();
    const retryButton = screen.getByRole("button", { name: "Retry" });
    await user.click(retryButton);

    expect(screen.getByText("hello")).toBeTruthy();
    expect((retryButton as HTMLButtonElement).disabled).toBe(true);
    expect(retryButton.getAttribute("aria-busy")).toBe("true");
    expect(firstResultRead).toHaveBeenCalledOnce();
    expect(retryResultRead).not.toHaveBeenCalled();

    finishRetry(successfulJobResource());
    expect(await screen.findByText("Test Job")).toBeTruthy();
    expect(screen.getByText("hello")).toBeTruthy();
    expect(retryResultRead).not.toHaveBeenCalled();
  });

  it("retries both resources after credential preparation becomes available", async () => {
    let finishJob!: (result: JobResource) => void;
    const pendingJob = new Promise<JobResource>((resolve) => {
      finishJob = resolve;
    });
    const readJob = vi.fn(() => pendingJob);
    const readResult = vi.fn(async () => successfulResultResource());
    prepareResultViewerReads
      .mockResolvedValueOnce({
        status: "error",
        message: "The requested credential is not saved for this API."
      })
      .mockResolvedValueOnce({
        status: "ready",
        readJob,
        readResult
      });
    const user = userEvent.setup();
    render(
      <ResultViewer
        route={route}
        runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }}
        ports={{} as ResultViewerPorts}
      />
    );

    const retry = await screen.findByRole("button", { name: "Retry" });
    await user.click(retry);

    expect((retry as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(
      "The requested credential is not saved for this API."
    )).toBeTruthy();
    finishJob(successfulJobResource());
    expect(await screen.findByText("Test Job")).toBeTruthy();
    expect(await screen.findByText("hello")).toBeTruthy();
    expect(readJob).toHaveBeenCalledOnce();
    expect(readResult).toHaveBeenCalledOnce();
  });

  it("never presents resources from the previous route", async () => {
    const nextRoute: ResultViewerRoute = {
      ...route,
      jobRef: requireJobRef("next Job reference", "job:two"),
      analysisResultRef: analysisResultRef(
        `analysis_result:sha256:${"d".repeat(64)}`
      )
    };
    const nextJobRead = vi.fn(async () => successfulJobResource(nextRoute));
    const nextResultRead = vi.fn(async () => successfulResultResource(nextRoute));
    prepareResultViewerReads
      .mockResolvedValueOnce({
        status: "ready",
        readJob: vi.fn(async () => successfulJobResource()),
        readResult: vi.fn(async () => successfulResultResource())
      })
      .mockResolvedValueOnce({
        status: "ready",
        readJob: nextJobRead,
        readResult: nextResultRead
      });
    const ports = {} as ResultViewerPorts;
    const runtimeConfig = { nmrApiOrigin: "https://api.example.test" };
    const rendered = render(
      <ResultViewer route={route} runtimeConfig={runtimeConfig} ports={ports} />
    );
    await screen.findByLabelText(route.jobRef);

    rendered.rerender(
      <ResultViewer route={nextRoute} runtimeConfig={runtimeConfig} ports={ports} />
    );

    expect(screen.queryByLabelText(route.jobRef)).toBeNull();
    expect(await screen.findByLabelText(nextRoute.jobRef)).toBeTruthy();
    expect(nextJobRead).toHaveBeenCalledOnce();
    expect(nextResultRead).toHaveBeenCalledOnce();
  });
});

type JobResource = ViewerResource<JobReadSuccess>;
type ResultResource = ViewerResource<JobAnalysisResultReadSuccess>;

function successfulJobResource(
  selectedRoute: ResultViewerRoute = route
): JobResource {
  return {
    status: "success",
    response: successfulJobResponse(selectedRoute)
  };
}

function successfulResultResource(
  selectedRoute: ResultViewerRoute = route
): ResultResource {
  return { status: "success", response: successfulResultResponse(selectedRoute) };
}

function successfulJobResponse(
  selectedRoute: ResultViewerRoute
): JobReadSuccess {
  return {
    schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
    job: jobSnapshot({ jobRef: selectedRoute.jobRef }),
    specification: testJobSpecification("Reference analysis input")
  };
}

function successfulResultResponse(
  selectedRoute: ResultViewerRoute
): JobAnalysisResultReadSuccess {
  return {
    schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
    jobRef: selectedRoute.jobRef,
    analysisResultRef: selectedRoute.analysisResultRef,
    executionAttemptRef: executionAttemptRef(
      `execution_attempt:sha256:${"b".repeat(64)}`
    ),
    resultSchemaId: testResultSchemaId("nmr.result.v1"),
    resultFingerprint: requireSha256Fingerprint(
      "test fingerprint",
      `sha256:${"c".repeat(64)}`
    ),
    resultByteLength: 5,
    createdAt: "2026-08-22T10:00:00Z",
    canonicalResultBase64: testCanonicalBase64("aGVsbG8=")
  };
}
