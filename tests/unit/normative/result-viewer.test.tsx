// @vitest-environment jsdom
import { cardFactLabel, cardReferenceControlViolations, cardsForReference } from "../helpers/card-reference-controls";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-read";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import type { JobAnalysisResultReadSuccess } from "../../../src/api/job-analysis-result-read";
import type { JobReadSuccess } from "../../../src/api/job-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireJobDescription } from "../../../src/api/job-description";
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
  executionAttemptRef,
  providerRef,
  projectRef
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
  credentialRef: credentialRef("credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266")
};
const RESULT_PROVIDER_REF = providerRef("provider:test");
const RESULT_SCHEMA_ID = testResultSchemaId(
  `nmr.result.v1\n  ${"schema-segment-".repeat(8)}`
);

afterEach(() => {
  cleanup();
  localStorage.clear();
  prepareResultViewerReads.mockReset();
});

describe("ResultViewer", () => {
  it("retains live Job colors and shows settled result provenance", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    let finishResult!: (result: ResultResource) => void;
    const pendingResult = new Promise<ResultResource>((resolve) => {
      finishResult = resolve;
    });
    const readJob = vi.fn(async () => successfulJobResource());
    const readResult = vi.fn(() => pendingResult);
    prepareResultViewerReads.mockResolvedValue({
      status: "ready",
      principalRef: "principal:user:test-user",
      readJob,
      readResult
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
    const jobCard = within(jobDetails).getByRole("article");
    expect.soft(cardReferenceControlViolations(document.body)).toEqual([]);
    expect(within(jobDetails).getByText("Test Job")).toBeTruthy();
    expect(within(jobDetails).getAllByRole("term").map(cardFactLabel)).toEqual(["State", "Analysis", "Created"]);
    expect(within(jobDetails).getByText("Open")).toBeTruthy();
    const reveal = within(jobDetails).getByRole("button", { name: "Show more of Additional Job details" });
    fireEvent.click(reveal);
    expect(within(jobDetails).getByRole("region", { name: "Additional Job details" }).querySelectorAll("dt").length).toBe(3);
    fireEvent.click(reveal);
    const additionalJobDetails = within(jobDetails).getByRole("region", {
      name: "Additional Job details"
    });
    expect(within(additionalJobDetails).getAllByRole("term").map(cardFactLabel)).toEqual([
      "Project",
      "Submitter",
      "Operation",
      "Request fingerprint",
      "Input fingerprint"
    ]);
    const initialColor = jobCard.style.backgroundColor;
    expect(initialColor).not.toBe("");
    const colorKeyControl = screen.getByRole("slider", {
      name: "Card color key"
    });
    expect(screen.queryByRole("slider", { name: "Column width" })).toBeNull();
    expect(colorKeyControl.getAttribute("aria-valuenow")).toBe("0");
    await user.click(within(jobDetails).getByRole("button", { name: "Show Job reference" }));
    const referenceNotice = await screen.findByRole("group", { name: "Job reference" });
    await user.click(within(referenceNotice).getByRole("button", { name: "Copy Job reference" }));
    expect(writeText).toHaveBeenLastCalledWith(route.jobRef);
    await user.click(within(referenceNotice).getByRole("button", { name: /^Dismiss notification:/ }));
    expect(prepareResultViewerReads).toHaveBeenCalledTimes(1);
    expect(readJob).toHaveBeenCalledTimes(1);
    expect(readResult).toHaveBeenCalledTimes(1);
    const analysisInput = screen.getByRole("region", {
      name: "Analysis input"
    });
    expect(within(analysisInput).getByText("Reference analysis input")).toBeTruthy();
    expect(analysisInput.style.backgroundColor)
      .toBe(jobCard.style.backgroundColor);
    fireEvent.wheel(colorKeyControl, { deltaY: 1 });
    await waitFor(() => {
      expect(colorKeyControl.getAttribute("aria-valuenow")).toBe("4");
    });
    const changedColor = jobCard.style.backgroundColor;
    expect(changedColor).not.toBe(initialColor);
    expect(analysisInput.style.backgroundColor).toBe(changedColor);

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
    expect(within(restoredJobDetails).getByRole("article").style.backgroundColor)
      .toBe(changedColor);
    const pendingResultDetails = screen.getByRole("region", {
      name: "Result details"
    });
    expect(cardsForReference(pendingResultDetails, route.analysisResultRef)).toHaveLength(1);
    await user.click(within(pendingResultDetails).getByRole("button", { name: "Show Result reference" }));
    const pendingReference = await screen.findByRole("group", { name: "Result reference" });
    expect(within(pendingReference).getByLabelText(route.analysisResultRef).textContent).toBe(route.analysisResultRef);
    await user.click(within(pendingReference).getByRole("button", { name: /^Dismiss notification:/ }));
    expect(prepareResultViewerReads).toHaveBeenCalledTimes(2);
    expect(readJob).toHaveBeenCalledTimes(2);
    expect(readResult).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status", {
      name: "Loading result details"
    })).toBeTruthy();
    finishResult(successfulResultResource());
    const resultDetails = await screen.findByRole("region", {
      name: "Result details"
    });
    expect(screen.getByRole("heading", {
      level: 1,
      name: "Result details"
    })).toBeTruthy();
    expect(resultDetails.compareDocumentPosition(restoredJobDetails) &
      Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(cardsForReference(document.body, route.analysisResultRef)).toHaveLength(1);
    expect(cardReferenceControlViolations(document.body)).toEqual([]);
    expect(within(resultDetails).getByLabelText(RESULT_PROVIDER_REF)).toBeTruthy();
    await user.click(within(resultDetails).getByRole("button", {
      name: "Copy Result schema ID"
    }));
    expect(writeText).toHaveBeenCalledWith(RESULT_SCHEMA_ID);
    await user.click(within(resultDetails).getByRole("button", { name: "Copy provider reference" }));
    expect(writeText).toHaveBeenLastCalledWith(RESULT_PROVIDER_REF);
    expect(within(resultDetails).getByText("5 bytes")).toBeTruthy();
    expect(within(resultDetails).getAllByRole("term").map(cardFactLabel)).toEqual([
      "Provider",
      "Size",
      "Attempt",
      "Created",
      "SHA-256"
    ]);
    const resultDisclosure = within(resultDetails).getByRole("button", {
      name: "Additional Result details"
    });
    const resultDisclosureContent = within(resultDetails).getByRole("region", {
      name: "Additional Result details"
    });
    expect(resultDisclosureContent.compareDocumentPosition(resultDisclosure) &
      Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(await screen.findByText("hello")).toBeTruthy();
    const information = screen.getByRole("button", { name: "About Molecule browser" });
    await user.click(information);
    const help = within(screen.getByRole("region", { name: "Notifications" }))
      .getByRole("group", { name: "About Molecule browser" });
    expect(within(help).getByText(/Enter a formula or SMILES/)).toBeTruthy();
    expect(document.activeElement).toBe(help);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(information));
    expect(screen.queryByRole("group", { name: "About Molecule browser" })).toBeNull();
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
      principalRef: "principal:user:test-user",
        readJob: vi.fn(async () => ({
          status: "error",
          message: "Job details unavailable."
        })),
        readResult: firstResultRead
      })
      .mockResolvedValueOnce({
        status: "ready",
      principalRef: "principal:user:test-user",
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
      principalRef: "principal:user:test-user",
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
    expect(screen.getByRole("link", { name: "Open workspace" }).getAttribute("href")).toBe("/");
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
      principalRef: "principal:user:test-user",
        readJob: vi.fn(async () => successfulJobResource()),
        readResult: vi.fn(async () => successfulResultResource())
      })
      .mockResolvedValueOnce({
        status: "ready",
      principalRef: "principal:user:test-user",
        readJob: nextJobRead,
        readResult: nextResultRead
      });
    const ports = {} as ResultViewerPorts;
    const runtimeConfig = { nmrApiOrigin: "https://api.example.test" };
    const rendered = render(
      <ResultViewer route={route} runtimeConfig={runtimeConfig} ports={ports} />
    );
    await waitFor(() => expect(cardsForReference(document.body, route.jobRef)).toHaveLength(1));

    rendered.rerender(
      <ResultViewer route={nextRoute} runtimeConfig={runtimeConfig} ports={ports} />
    );

    expect(cardsForReference(document.body, route.jobRef)).toHaveLength(0);
    await waitFor(() => expect(cardsForReference(document.body, nextRoute.jobRef)).toHaveLength(1));
    expect(nextJobRead).toHaveBeenCalledOnce();
    expect(nextResultRead).toHaveBeenCalledOnce();
  });

  it.each((["Job", "Result", "credential", "API origin"] as const).flatMap(changed =>
    (["Job", "Result"] as const).map(heldResource => ({ changed, heldResource }))
  ))("ignores a successful old $heldResource read after the $changed target changes", async ({ changed, heldResource }) => {
    let finishJob!: (resource: JobResource) => void;
    let finishResult!: (resource: ResultResource) => void;
    const pendingJob = new Promise<JobResource>(resolve => { finishJob = resolve; });
    const pendingResult = new Promise<ResultResource>(resolve => { finishResult = resolve; });
    // Ignore cancellation deliberately: a buffered response can settle after retirement.
    const oldJobRead = vi.fn(() => heldResource === "Job" ? pendingJob : Promise.resolve(successfulJobResource()));
    const oldResultRead = vi.fn(() => pendingResult);
    const nextRoute: ResultViewerRoute = {
      ...route,
      ...(changed === "Job" ? { jobRef: requireJobRef("next Job", "job:two") } : {}),
      ...(changed === "Result" ? { analysisResultRef: analysisResultRef(`analysis_result:sha256:${"d".repeat(64)}`) } : {}),
      ...(changed === "credential" ? { credentialRef: credentialRef(`credential:user:key:v1:${"e".repeat(64)}`) } : {})
    };
    const runtimeConfig = { nmrApiOrigin: "https://api.example.test" };
    const nextRuntimeConfig = changed === "API origin" ? { nmrApiOrigin: "https://other-api.example.test" } : runtimeConfig;
    const nextJob = {
      ...successfulJobResponse(nextRoute),
      job: jobSnapshot({
        jobRef: nextRoute.jobRef,
        projectRef: projectRef("project:current"),
        description: requireJobDescription("current Job description", "Current scope Job")
      })
    };
    prepareResultViewerReads
      .mockResolvedValueOnce({ status: "ready", principalRef: "principal:user:previous", readJob: oldJobRead, readResult: oldResultRead })
      .mockResolvedValueOnce({
        status: "ready", principalRef: "principal:user:current",
        readJob: vi.fn(async () => ({ status: "success", response: nextJob } as const)),
        readResult: vi.fn(async () => ({ status: "error", message: "Current scope result unavailable" } as const))
      });
    const ports = {} as ResultViewerPorts;
    const view = render(<ResultViewer route={route} runtimeConfig={runtimeConfig} ports={ports} />);
    try {
      await waitFor(() => expect(heldResource === "Job" ? oldJobRead : oldResultRead).toHaveBeenCalledOnce());
      view.rerender(<ResultViewer route={nextRoute} runtimeConfig={nextRuntimeConfig} ports={ports} />);
      await screen.findByText("Current scope Job");
      await screen.findByText("Current scope result unavailable");
      fireEvent.click(within(screen.getByRole("region", { name: "Job details" }))
        .getByRole("button", { name: "Show more of Additional Job details" }));
      await act(async () => {
        finishJob(successfulJobResource());
        finishResult(successfulResultResource());
      });
      const jobDetails = screen.getByRole("region", { name: "Job details" });
      expect(cardsForReference(jobDetails, nextRoute.jobRef)).toHaveLength(1);
      expect(within(jobDetails).getByText("Current scope Job")).toBeTruthy();
      expect(within(jobDetails).getByLabelText("project:current").textContent).toBe("project:current");
      expect(screen.getByText("Current scope result unavailable")).toBeTruthy();
      expect(screen.queryByText("hello")).toBeNull();
      expect(screen.queryByRole("link", { name: "Download result bytes" })).toBeNull();
      if (heldResource === "Job") expect(oldResultRead).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      await act(async () => {
        finishJob(successfulJobResource());
        finishResult(successfulResultResource());
      });
    }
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
    providerRef: RESULT_PROVIDER_REF,
    resultSchemaId: RESULT_SCHEMA_ID,
    resultFingerprint: requireSha256Fingerprint(
      "test fingerprint",
      `sha256:${"c".repeat(64)}`
    ),
    resultByteLength: 5,
    createdAt: "2026-08-22T10:00:00Z",
    canonicalResultBase64: testCanonicalBase64("aGVsbG8=")
  };
}
