// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnalysisResultListItem } from "../../../src/api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../../src/api/job-analysis-result-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireProviderRef } from "../../../src/api/provider-ref";
import { requireAnalysisResultRef } from "../../../src/api/analysis-result-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { testAnalysisResultListCursor } from "../helpers/list-cursor-token";
import {
  AnalysisResultsPanel
} from "../../../src/features/analysis-results/AnalysisResultsPanel";
import {
  admitAnalysisResultPage,
  admitAnalysisResultRead,
  type AnalysisResultListState,
  type AnalysisResultReadState
} from "../../../src/features/analysis-results/analysis-result-state";

const resultRef = (hex: string) =>
  requireAnalysisResultRef("test AnalysisResult reference", `analysis_result:sha256:${hex}`);
const fingerprint = (hex: string) =>
  requireSha256Fingerprint("test fingerprint", `sha256:${hex}`);
const RESULT_REF = resultRef("a".repeat(64));
const JOB_REF = requireJobRef("test Job reference", "job:one");
const item: AnalysisResultListItem = {
  analysisResultRef: RESULT_REF,
  providerRef: requireProviderRef("test provider reference", "provider:one"),
  resultSchemaId: "nmr.result.v1",
  resultFingerprint: fingerprint("b".repeat(64)),
  resultByteLength: 7,
  createdAt: "2026-07-13T10:00:00Z"
};

const handlers = {
  onRefresh: vi.fn(),
  onLoadMore: vi.fn(),
  onOpen: vi.fn()
};

let createdBlob: Blob | undefined;
const revokeObjectUrl = vi.fn();

beforeEach(() => {
  createdBlob = undefined;
  revokeObjectUrl.mockClear();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((blob: Blob) => {
      createdBlob = blob;
      return "blob:verified-result";
    })
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revokeObjectUrl
  });
});

afterEach(() => {
  cleanup();
});

describe("AnalysisResultsPanel", () => {
  it("states an empty accepted-result set truthfully", () => {
    render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{ status: "success", jobRef: JOB_REF, results: [], nextCursor: null }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
      />
    );
    expect(screen.getByText("No accepted results yet.")).toBeTruthy();
    expect(screen.queryByText(/complete|running/i)).toBeNull();
  });

  it("retains page-one metadata and retries the failed page cursor", async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn();
    render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{
          status: "error",
          jobRef: JOB_REF,
          results: [item],
          retryCursor: testAnalysisResultListCursor("page_two"),
          message: "Results page failed."
        }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
        onLoadMore={onLoadMore}
      />
    );
    expect(screen.getByText("provider:one")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry results" }));
    expect(onLoadMore).toHaveBeenCalledWith({
      jobRef: JOB_REF,
      cursor: "page_two"
    });
  });

  it("keeps retained results readable while an append page loads", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { rerender } = render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{
          status: "success",
          jobRef: JOB_REF,
          results: [item],
          nextCursor: testAnalysisResultListCursor("page_two")
        }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
        onOpen={onOpen}
      />
    );
    const loadMore = screen.getByRole("button", { name: "Load more results" });
    loadMore.focus();
    rerender(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{
          status: "running",
          jobRef: JOB_REF,
          results: [item],
          loadingMore: true,
          loadingCursor: testAnalysisResultListCursor("page_two")
        }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
        onOpen={onOpen}
      />
    );
    const loading = screen.getByRole("button", { name: "Loading more results" });
    expect(loading).toBe(loadMore);
    expect(loading.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(loading);
    const open = screen.getByRole("button", { name: /Open result/ }) as HTMLButtonElement;
    expect(open.disabled).toBe(false);
    await user.click(open);
    expect(onOpen).toHaveBeenCalledWith({ jobRef: JOB_REF, item });
  });

  it("holds retained-result reads while replacement membership is refreshing", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{ status: "running", jobRef: JOB_REF, results: [item], loadingMore: false }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
        onOpen={onOpen}
      />
    );
    expect(screen.getByRole("button", { name: "Refreshing results" })).toBeTruthy();
    expect(
      screen.getByText("Refreshing accepted results; 1 previously verified shown.")
    ).toBeTruthy();
    const open = screen.getByRole("button", { name: /Open result/ }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    await user.click(open);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("admits only exact canonical metadata from a settled retained set", () => {
    const state = {
      status: "error",
      jobRef: JOB_REF,
      results: [item],
      message: "Refresh failed."
    } satisfies AnalysisResultListState;

    expect(admitAnalysisResultRead(state, JOB_REF, {
      jobRef: JOB_REF,
      item: { ...item }
    })).toEqual({
      jobRef: JOB_REF,
      item
    });
    expect(admitAnalysisResultRead(state, JOB_REF, {
      jobRef: JOB_REF,
      item: {
        ...item,
        resultFingerprint: fingerprint("c".repeat(64))
      }
    })).toBeUndefined();
    expect(admitAnalysisResultRead({
      status: "running",
      jobRef: JOB_REF,
      results: [item],
      loadingMore: false
    }, JOB_REF, { jobRef: JOB_REF, item })).toBeUndefined();
    expect(admitAnalysisResultRead({
      status: "running",
      jobRef: JOB_REF,
      results: [item],
      loadingMore: true,
      loadingCursor: testAnalysisResultListCursor("page_two")
    }, JOB_REF, { jobRef: JOB_REF, item: { ...item } })).toEqual({
      jobRef: JOB_REF,
      item
    });
    expect(admitAnalysisResultRead(
      state,
      requireJobRef("other Job reference", "job:other"),
      { jobRef: JOB_REF, item }
    )).toBeUndefined();
    expect(admitAnalysisResultRead(
      state,
      JOB_REF,
      {
        jobRef: requireJobRef("other Job reference", "job:other"),
        item
      }
    )).toBeUndefined();
  });

  it("admits only the current Job's published result continuation", () => {
    const cursor = testAnalysisResultListCursor("page_two");
    const state = {
      status: "success",
      jobRef: JOB_REF,
      results: [item],
      nextCursor: cursor
    } satisfies AnalysisResultListState;
    const target = { jobRef: JOB_REF, cursor };

    expect(admitAnalysisResultPage(state, JOB_REF, target)).toEqual(target);
    expect(admitAnalysisResultPage(
      state,
      requireJobRef("other Job reference", "job:other"),
      target
    )).toBeUndefined();
    expect(admitAnalysisResultPage(state, JOB_REF, {
      jobRef: requireJobRef("other Job reference", "job:other"),
      cursor
    })).toBeUndefined();
    expect(admitAnalysisResultPage(state, JOB_REF, {
      jobRef: JOB_REF,
      cursor: testAnalysisResultListCursor("page_one")
    })).toBeUndefined();
  });

  it("does not describe an initial failed refresh as an empty success", () => {
    render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{ status: "error", jobRef: JOB_REF, results: [], message: "Refresh failed." }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Refresh failed.");
    expect(screen.queryByText("No accepted results yet.")).toBeNull();
  });

  it("does not retry result-list state from another Job scope", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    const onLoadMore = vi.fn();
    render(
      <AnalysisResultsPanel
        selectedJobRef={requireJobRef("other Job reference", "job:other")}
        listState={{
          status: "error",
          jobRef: JOB_REF,
          results: [item],
          retryCursor: testAnalysisResultListCursor("page_two"),
          message: "Results page failed."
        }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
        onRefresh={onRefresh}
        onLoadMore={onLoadMore}
      />
    );

    const retry = screen.getByRole("button", {
      name: "Retry results"
    }) as HTMLButtonElement;
    expect(retry.disabled).toBe(true);
    retry.removeAttribute("disabled");
    await user.click(retry);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it("retries a failed read with the exact selected metadata", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{ status: "success", jobRef: JOB_REF, results: [item], nextCursor: null }}
        readState={{ status: "error", jobRef: JOB_REF, item, message: "Read failed." }}
        disabled={false}
        {...handlers}
        onOpen={onOpen}
      />
    );
    await user.click(screen.getByRole("button", { name: "Retry selected result" }));
    expect(onOpen).toHaveBeenCalledWith({ jobRef: JOB_REF, item });
  });

  it("does not retry a failed read from another Job scope", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const otherJobRef = requireJobRef("other Job reference", "job:other");
    render(
      <AnalysisResultsPanel
        selectedJobRef={otherJobRef}
        listState={{
          status: "success",
          jobRef: otherJobRef,
          results: [item],
          nextCursor: null
        }}
        readState={{
          status: "error",
          jobRef: JOB_REF,
          item,
          message: "Read failed."
        }}
        disabled={false}
        {...handlers}
        onOpen={onOpen}
      />
    );

    const retry = screen.getByRole("button", {
      name: "Retry selected result"
    }) as HTMLButtonElement;
    expect(retry.disabled).toBe(true);
    await user.click(retry);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("holds failed-read recovery while the selected Job is revalidated", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const props = {
      selectedJobRef: JOB_REF,
      listState: {
        status: "success",
        jobRef: JOB_REF,
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      readState: {
        status: "error",
        jobRef: JOB_REF,
        item,
        message: "Read failed."
      } satisfies AnalysisResultReadState,
      ...handlers,
      onOpen
    };
    const { rerender } = render(
      <AnalysisResultsPanel {...props} disabled />
    );
    const retry = screen.getByRole("button", {
      name: "Retry selected result"
    }) as HTMLButtonElement;
    const alert = screen.getByRole("alert");
    expect(document.activeElement).toBe(alert);
    expect(retry.disabled).toBe(true);
    await user.click(retry);
    expect(onOpen).not.toHaveBeenCalled();

    rerender(<AnalysisResultsPanel {...props} disabled={false} />);
    const enabledRetry = screen.getByRole("button", {
      name: "Retry selected result"
    }) as HTMLButtonElement;
    expect(enabledRetry).toBe(retry);
    expect(screen.getByRole("alert")).toBe(alert);
    expect(document.activeElement).toBe(alert);
    expect(enabledRetry.disabled).toBe(false);
    await user.click(enabledRetry);
    expect(onOpen).toHaveBeenCalledWith({ jobRef: JOB_REF, item });
  });

  it("focuses a completed read when its initiating control still owns focus", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const props = {
      selectedJobRef: JOB_REF,
      listState: {
        status: "success",
        jobRef: JOB_REF,
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      disabled: false,
      onOpen,
      onRefresh: handlers.onRefresh,
      onLoadMore: handlers.onLoadMore
    };
    const { rerender } = render(
      <AnalysisResultsPanel {...props} readState={{ status: "idle" }} />
    );
    await user.click(screen.getByRole("button", { name: /Open result/ }));
    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "running",
      jobRef: JOB_REF,
      analysisResultRef: RESULT_REF
    }} />);
    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "success",
      response: readSuccess(new TextEncoder().encode("{}"))
    }} />);

    expect(document.activeElement).toBe(
      screen.getByText(/Integrity verified/).closest('[tabindex="-1"]')
    );
  });

  it("does not steal focus when a read completes after the user moves away", async () => {
    const user = userEvent.setup();
    const outside = document.createElement("button");
    document.body.append(outside);
    const props = {
      selectedJobRef: JOB_REF,
      listState: {
        status: "success",
        jobRef: JOB_REF,
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      disabled: false,
      ...handlers
    };
    const { rerender } = render(
      <AnalysisResultsPanel {...props} readState={{ status: "idle" }} />
    );
    await user.click(screen.getByRole("button", { name: /Open result/ }));
    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "running",
      jobRef: JOB_REF,
      analysisResultRef: RESULT_REF
    }} />);
    outside.focus();
    outside.remove();
    expect(document.activeElement).toBe(document.body);

    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "success",
      response: readSuccess(new TextEncoder().encode("{}"))
    }} />);

    expect(document.activeElement).toBe(document.body);
  });

  it("renders verified JSON bytes", () => {
    const canonicalText = '{ "spectrum": [1.00, 2e0] }\n';
    const response = readSuccess(new TextEncoder().encode(canonicalText));
    render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{ status: "success", jobRef: JOB_REF, results: [item], nextCursor: null }}
        readState={{ status: "success", response }}
        disabled={false}
        {...handlers}
      />
    );
    expect(screen.getByText("Integrity verified. SHA-256 and byte length match.")).toBeTruthy();
    expect((screen.getByLabelText("Canonical JSON result") as HTMLTextAreaElement).value).toBe(canonicalText);
  });

  it("downloads exact verified binary bytes with a deterministic safe filename", async () => {
    const { unmount } = render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{ status: "success", jobRef: JOB_REF, results: [item], nextCursor: null }}
        readState={{ status: "success", response: readSuccess(new Uint8Array([0xff, 0x00])) }}
        disabled={false}
        {...handlers}
      />
    );
    expect(screen.getByText(/Binary result: 2 bytes verified/)).toBeTruthy();
    expect(screen.queryByLabelText("Canonical JSON result")).toBeNull();
    const download = screen.getByRole("link", { name: "Download verified result" }) as HTMLAnchorElement;
    expect(download.download).toMatch(/^analysis_result-sha256-[a-f0-9]+--nmr.result.v1\.bin$/);
    expect(new Uint8Array(await readBlob(createdBlob!))).toEqual(new Uint8Array([0xff, 0x00]));
    unmount();
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:verified-result");
  });

  it("never reuses a prior result download link for new verified bytes", async () => {
    const firstBytes = new Uint8Array([0xff, 0x00]);
    const secondBytes = new Uint8Array([0xfe, 0x01]);
    const createdBlobs: Blob[] = [];
    vi.mocked(URL.createObjectURL).mockImplementation((value) => {
      if (!(value instanceof Blob)) throw new Error("Expected a result Blob.");
      const blob = value;
      createdBlobs.push(blob);
      return `blob:verified-result-${createdBlobs.length}`;
    });
    const props = {
      selectedJobRef: JOB_REF,
      listState: {
        status: "success",
        jobRef: JOB_REF,
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      disabled: false,
      ...handlers
    };
    const { rerender } = render(
      <AnalysisResultsPanel
        {...props}
        readState={{ status: "success", response: readSuccess(firstBytes) }}
      />
    );
    const firstLink = screen.getByRole("link", {
      name: "Download verified result"
    });
    expect(firstLink.getAttribute("href")).toBe("blob:verified-result-1");

    rerender(
      <AnalysisResultsPanel
        {...props}
        readState={{
          status: "success",
          response: readSuccess(secondBytes, {
            analysisResultRef: resultRef("c".repeat(64)),
            resultFingerprint: fingerprint("d".repeat(64))
          })
        }}
      />
    );

    const secondLink = screen.getByRole("link", {
      name: "Download verified result"
    });
    expect(secondLink).not.toBe(firstLink);
    expect(secondLink.getAttribute("href")).toBe("blob:verified-result-2");
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:verified-result-1");
    expect(new Uint8Array(await readBlob(createdBlobs[1]!))).toEqual(secondBytes);
  });

  it("states when verified-result downloads are unsupported", () => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: undefined
    });
    render(
      <AnalysisResultsPanel
        selectedJobRef={JOB_REF}
        listState={{ status: "success", jobRef: JOB_REF, results: [item], nextCursor: null }}
        readState={{
          status: "success",
          response: readSuccess(new Uint8Array([0xff, 0x00]))
        }}
        disabled={false}
        {...handlers}
      />
    );

    expect(
      screen.getByText(
        "Verified-result download is not supported by this browser."
      )
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Download verified result" })
    ).toBeNull();
  });
});

function readSuccess(
  bytes: Uint8Array,
  overrides: Partial<JobAnalysisResultReadSuccess> = {}
): JobAnalysisResultReadSuccess {
  return {
    schemaId: "nmr.job.analysis_result.read.response.v1",
    jobRef: JOB_REF,
    analysisResultRef: RESULT_REF,
    resultSchemaId: "nmr.result.v1",
    resultFingerprint: item.resultFingerprint,
    resultByteLength: bytes.byteLength,
    createdAt: item.createdAt,
    canonicalResultBytes: bytes,
    ...overrides
  };
}

function readBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
