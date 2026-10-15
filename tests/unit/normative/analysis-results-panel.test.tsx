// @vitest-environment jsdom
import { refreshResource } from "../helpers/refreshable-resource";
import {
  analysisResultRef,
  executionAttemptRef,
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-analysis-result-read";
import type { AnalysisResultListItem } from "../../../src/api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../../src/api/job-analysis-result-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { testAnalysisResultListCursor } from "../helpers/list-cursor-token";
import { testResultSchemaId } from "../helpers/result-schema-id";
import { testCanonicalBase64 } from "../helpers/canonical-base64";
import {
  AnalysisResultsPanel as DetachedAnalysisResultsPanel
} from "../../../src/features/workspace/AnalysisResultsPanel";
import { analysisResultsPanelModel } from "../../../src/features/workspace/analysis-results-panel-model";
import { analysisResultPageTarget, analysisResultReadRetryTarget, analysisResultReadTarget } from "../../../src/features/workspace/analysis-result-state";
import { FeatureErrorBoundary } from "../../../src/ui/FeatureErrorBoundary";
import {
  type AnalysisResultListState,
  type AnalysisResultReadState
} from "../../../src/features/workspace/analysis-result-state";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";

const depictSmiles = vi.hoisted(() => vi.fn());
const loadSmilesDepictionFont = vi.hoisted(() => vi.fn());
const prepareSmiles = vi.hoisted(() => vi.fn());
const prepareSmilesFilter = vi.hoisted(() => vi.fn());
vi.mock(
  "../../../src/features/workspace/result-presentation/smiles-depiction-font",
  () => ({ loadSmilesDepictionFont })
);
vi.mock(
  "../../../src/features/workspace/result-presentation/smiles-depiction-runtime",
  () => ({ depictSmiles })
);
vi.mock(
  "../../../src/features/workspace/result-presentation/smiles-preparation-runtime",
  () => ({ prepareSmiles, prepareSmilesFilter })
);

const resultRef = (hex: string) =>
  analysisResultRef(`analysis_result:sha256:${hex}`);
const fingerprint = (hex: string) =>
  requireSha256Fingerprint("test fingerprint", `sha256:${hex}`);
const RESULT_REF = resultRef("a".repeat(64));
const ATTEMPT_REF = executionAttemptRef(
  `execution_attempt:sha256:${"c".repeat(64)}`
);
const JOB_REF = requireJobRef("test Job reference", "job:one");
const UNPARSED_SMILES = "C(C)(C)(C";
const JOB_SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha"),
  jobRef: JOB_REF
} satisfies JobRequestScope;
const item: AnalysisResultListItem = {
  analysisResultRef: RESULT_REF,
  executionAttemptRef: ATTEMPT_REF,
  providerRef: providerRef("provider:one"),
  resultSchemaId: testResultSchemaId("nmr.result.v1"),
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

function AnalysisResultsPanel(props: {
  currentJobScope?: JobRequestScope | undefined;
  listState: AnalysisResultListState;
  readState: AnalysisResultReadState;
  onRefresh: () => void;
  onLoadMore: (target: unknown) => void;
  onOpen: (target: unknown) => void;
}) {
  const { currentJobScope, listState, readState, onRefresh, onLoadMore, onOpen } = props;
  return (
    <FeatureErrorBoundary label="Result display">
      <ProjectedAnalysisResultsPanel
        currentJobScope={currentJobScope}
        listState={listState}
        readState={readState}
        onRefresh={onRefresh}
        onLoadMore={onLoadMore}
        onOpen={onOpen}
      />
    </FeatureErrorBoundary>
  );
}

function ProjectedAnalysisResultsPanel(props: Parameters<typeof AnalysisResultsPanel>[0]) {
  const { currentJobScope, listState, readState, onRefresh, onLoadMore, onOpen } = props;
  const selection = currentJobScope === undefined ? {} : { currentJobScope };
  const model = analysisResultsPanelModel({
    state: { list: listState, read: readState },
    selection
  });
  return (
    <DetachedAnalysisResultsPanel refreshResource={refreshResource(props.onRefresh)}
      manualReadStatus="ready"
      model={model}
      actions={{
        onRefresh,
        onContinue: () => {
          const target = analysisResultPageTarget(listState);
          if (target !== undefined) onLoadMore(target);
        },
        onOpen: (analysisResultRef) => {
          const item = listState.status === "idle"
            ? undefined
            : listState.results.find((candidate) => candidate.analysisResultRef === analysisResultRef);
          const target = item === undefined ? undefined : analysisResultReadTarget(listState, item);
          if (target !== undefined) onOpen(target);
        },
        onRetryRead: () => {
          const target = analysisResultReadRetryTarget(listState, readState);
          if (target !== undefined) onOpen(target);
        }
      }}
    />
  );
}

beforeEach(() => {
  loadSmilesDepictionFont.mockReset();
  loadSmilesDepictionFont.mockResolvedValue(undefined);
  prepareSmiles.mockReset();
  prepareSmiles.mockImplementation(async (candidates: readonly string[]) =>
    candidates.map((smiles) => (
      smiles === UNPARSED_SMILES || smiles.length > 256
    )
      ? undefined
      : {
          smiles: smiles === "C1=CC=CC=C1" ? "c1ccccc1" : smiles,
          formula: "C6H6",
          withStereo: smiles,
          withoutStereo: smiles
        }));
  prepareSmilesFilter.mockReset();
  prepareSmilesFilter.mockImplementation(async (smiles: string) => ({
    kind: "prepared",
    canonicalized: {
      smiles,
      formula: "C6H6",
      withStereo: smiles,
      withoutStereo: smiles
    }
  }));
  depictSmiles.mockReset();
  depictSmiles.mockImplementation((smiles: string, _target: SVGSVGElement) => {
    if (smiles.length > 1_024) return "too-large";
    if (smiles === UNPARSED_SMILES) return "parser-rejected";
    return "drawn";
  });
  createdBlob = undefined;
  revokeObjectUrl.mockClear();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((blob: Blob) => {
      createdBlob = blob;
      return "blob:result-bytes";
    })
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revokeObjectUrl
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AnalysisResultsPanel", () => {
  it("shows when the current result list was refreshed", () => {
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{
          status: "success",
          ...JOB_SCOPE,
          results: [],
          cursorHistory: [],
          nextCursor: null,
          lastRefreshedAt: "2026-08-08T09:00:00Z"
        }}
        readState={{ status: "idle" }}
        onRefresh={vi.fn()}
        onLoadMore={vi.fn()}
        onOpen={vi.fn()}
      />
    );

    expect(screen.getByText(/Last refreshed/).querySelector("time")
      ?.getAttribute("datetime")).toBe("2026-08-08T09:00:00Z");
  });

  it("keeps a blocked refresh reachable and explains why it cannot run", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={undefined}
        listState={{ status: "idle" }}
        readState={{ status: "idle" }}
        {...handlers}
        onRefresh={onRefresh}
      />
    );
    const refresh = screen.getByRole("button", { name: "Refresh results" });
    expect(refresh.getAttribute("title")).toContain(refresh.getAttribute("aria-label"));
    expect(refresh.getAttribute("aria-disabled")).toBe("true");
    expect(refresh.getAttribute("aria-describedby"))
      .toBe(screen.getByText("No job selected.").id);
    expect(screen.queryByRole("status")).toBeNull();
    refresh.focus();
    expect(document.activeElement).toBe(refresh);
    await user.click(refresh);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("states an empty accepted-result set truthfully", () => {
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [], nextCursor: null }}
        readState={{ status: "idle" }}
        {...handlers}
      />
    );
    expect(screen.getByText("No results.")).toBeTruthy();
    expect(screen.queryByText(/complete|running/i)).toBeNull();
  });

  it("keeps pagination available after an accepted empty page", async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{
          status: "success",
          ...JOB_SCOPE,
          cursorHistory: [],
          results: [],
          nextCursor: testAnalysisResultListCursor("page_two")
        }}
        readState={{ status: "idle" }}
        {...handlers}
        onLoadMore={onLoadMore}
      />
    );

    expect(screen.getByText("No results.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Load more results" }));
    expect(onLoadMore).toHaveBeenCalledWith({
      kind: "continuation",
      scope: JOB_SCOPE,
      cursor: "page_two",
      consumedCursors: []
    });
  });

  it("retains page-one metadata and retries the failed page cursor", async () => {
    const user = userEvent.setup();
    const onLoadMore = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{
          status: "error",
          cause: "request-failure",
          ...JOB_SCOPE,
          cursorHistory: [],
          results: [item],
          retryCursor: testAnalysisResultListCursor("page_two"),
          message: "Results page failed."
        }}
        readState={{ status: "idle" }}
        {...handlers}
        onLoadMore={onLoadMore}
      />
    );
    expect(screen.getByText("provider:one")).toBeTruthy();
    expect(screen.getByLabelText(ATTEMPT_REF)).toBeTruthy();
    expect(screen.getByRole("button", {
      name: "Copy execution attempt reference"
    })).toBeTruthy();
    expect(screen.queryByText("Result reference and checksum")).toBeNull();
    expect(screen.getByRole("button", { name: "Copy result reference" }))
      .toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy result SHA-256" }))
      .toBeTruthy();
    await user.click(screen.getByRole("button", {
      name: "Retry loading more results"
    }));
    expect(onLoadMore).toHaveBeenCalledWith({
      kind: "continuation",
      scope: JOB_SCOPE,
      cursor: "page_two",
      consumedCursors: []
    });
  });

  it("keeps retained results readable while an append page loads", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const { rerender } = render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{
          status: "success",
          ...JOB_SCOPE,
          cursorHistory: [],
          results: [item],
          nextCursor: testAnalysisResultListCursor("page_two")
        }}
        readState={{ status: "idle" }}
        {...handlers}
        onOpen={onOpen}
      />
    );
    const loadMore = screen.getByRole("button", { name: "Load more results" });
    loadMore.focus();
    rerender(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{
          status: "running",
          ...JOB_SCOPE,
          cursorHistory: [],
          results: [item],
          loadingCursor: testAnalysisResultListCursor("page_two")
        }}
        readState={{ status: "idle" }}
        {...handlers}
        onOpen={onOpen}
      />
    );
    const loading = screen.getByRole("button", { name: "Load more results" });
    expect(loading).toBe(loadMore);
    expect((loading as HTMLButtonElement).disabled).toBe(true);
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(document.activeElement).toBe(loading);
    const open = screen.getByRole("button", { name: /View result/ }) as HTMLButtonElement;
    expect(open.disabled).toBe(false);
    await user.click(open);
    expect(onOpen).toHaveBeenCalledWith({ scope: JOB_SCOPE, item });
  });

  it("holds retained-result reads while replacement membership is refreshing", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "running", ...JOB_SCOPE, cursorHistory: [], results: [item] }}
        readState={{ status: "idle" }}
        {...handlers}
        onOpen={onOpen}
      />
    );
    const refresh = screen.getByRole("button", { name: "Refresh results" });
    expect((refresh as HTMLButtonElement).disabled).toBe(true);
    expect(refresh.getAttribute("aria-busy")).toBe("true");
    expect(
      screen.getByText("Refreshing results. 1 previously loaded result remains visible.")
    ).toBeTruthy();
    const open = screen.getByRole("button", { name: /View result/ }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    await user.click(open);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("does not describe an initial failed refresh as an empty success", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "error", cause: "request-failure", ...JOB_SCOPE, cursorHistory: [], results: [], message: "Refresh failed." }}
        readState={{ status: "idle" }}
        {...handlers}
        onRefresh={onRefresh}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Refresh failed.");
    expect(screen.queryByText("No results.")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Load results again" }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("does not render or retry result-list state from another Job scope", () => {
    const onRefresh = vi.fn();
    const onLoadMore = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={{
          ...JOB_SCOPE,
          jobRef: requireJobRef("other Job reference", "job:other")
        }}
        listState={{
          status: "error",
          cause: "request-failure",
          ...JOB_SCOPE,
          cursorHistory: [],
          results: [item],
          retryCursor: testAnalysisResultListCursor("page_two"),
          message: "Results page failed."
        }}
        readState={{ status: "idle" }}
        {...handlers}
        onRefresh={onRefresh}
        onLoadMore={onLoadMore}
      />
    );

    expect(screen.queryByText("Results page failed.")).toBeNull();
    expect(screen.queryByText("provider:one")).toBeNull();
    expect(screen.queryByRole("button", {
      name: "Retry loading more results"
    })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it("retries a failed read with the exact selected metadata", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{ status: "error", ...JOB_SCOPE, item, message: "Read failed." }}
        {...handlers}
        onOpen={onOpen}
      />
    );
    await user.click(screen.getByRole("button", { name: "Retry selected result" }));
    expect(onOpen).toHaveBeenCalledWith({ scope: JOB_SCOPE, item });
  });

  it("does not render or retry a failed read from another Job scope", () => {
    const onOpen = vi.fn();
    const otherJobRef = requireJobRef("other Job reference", "job:other");
    const otherJobScope = { ...JOB_SCOPE, jobRef: otherJobRef };
    render(
      <AnalysisResultsPanel
        currentJobScope={otherJobScope}
        listState={{
          status: "success",
          ...otherJobScope,
          cursorHistory: [],
          results: [item],
          nextCursor: null
        }}
        readState={{
          status: "error",
          ...JOB_SCOPE,
          item,
          message: "Read failed."
        }}
        {...handlers}
        onOpen={onOpen}
      />
    );

    expect(screen.queryByText("Read failed.")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Retry selected result" })
    ).toBeNull();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("focuses a completed read when its initiating control still owns focus", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const props = {
      currentJobScope: JOB_SCOPE,
      listState: {
        status: "success",
        ...JOB_SCOPE,
        cursorHistory: [],
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      onOpen,
      onRefresh: handlers.onRefresh,
      onLoadMore: handlers.onLoadMore
    };
    const { rerender } = render(
      <AnalysisResultsPanel {...props} readState={{ status: "idle" }} />
    );
    await user.click(screen.getByRole("button", { name: /View result/ }));
    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "running",
      ...JOB_SCOPE,
      analysisResultRef: RESULT_REF
    }} />);
    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "success",
      ...JOB_SCOPE,
      response: readSuccess(new TextEncoder().encode("{}"))
    }} />);

    expect(document.activeElement).toBe(
      screen.getByRole("group", { name: "Result display" })
    );
  });

  it("does not steal focus when a read completes after the user moves away", async () => {
    const user = userEvent.setup();
    const outside = document.createElement("button");
    document.body.append(outside);
    const props = {
      currentJobScope: JOB_SCOPE,
      listState: {
        status: "success",
        ...JOB_SCOPE,
        cursorHistory: [],
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      ...handlers
    };
    const { rerender } = render(
      <AnalysisResultsPanel {...props} readState={{ status: "idle" }} />
    );
    await user.click(screen.getByRole("button", { name: /View result/ }));
    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "running",
      ...JOB_SCOPE,
      analysisResultRef: RESULT_REF
    }} />);
    outside.focus();
    outside.remove();
    expect(document.activeElement).toBe(document.body);

    rerender(<AnalysisResultsPanel {...props} readState={{
      status: "success",
      ...JOB_SCOPE,
      response: readSuccess(new TextEncoder().encode("{}"))
    }} />);

    expect(document.activeElement).toBe(document.body);
  });

  it("defaults strict JSON to a formatted preview and retains original text", async () => {
    const user = userEvent.setup();
    const canonicalText = '{ "spectrum": [1.00, 2e0] }\n';
    const response = readSuccess(new TextEncoder().encode(canonicalText));
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{ status: "success", ...JOB_SCOPE, response }}
        {...handlers}
      />
    );
    expect(screen.queryByText(/SHA-256 and size match the API/)).toBeNull();
    expect(screen.getByRole("region", { name: "Result content" })).toBeTruthy();
    expect(screen.queryByText("Preview format")).toBeNull();
    const formattedChoice = screen.getByRole("tab", { name: "Formatted JSON" });
    const originalChoice = screen.getByRole("tab", { name: "Text" });
    expect(formattedChoice.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel", { name: "Formatted JSON" }).textContent).toBe(
      '{\n  "spectrum": [\n    1.00,\n    2e0\n  ]\n}'
    );
    const download = screen.getByRole("link", { name: "Download result bytes" });
    const downloadHref = download.getAttribute("href");
    expect(download.getAttribute("download")).toMatch(/\.bin$/);

    await user.click(originalChoice);
    expect(originalChoice.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel", { name: "Text" }).textContent).toBe(canonicalText);
    expect(download.getAttribute("href")).toBe(downloadHref);

    await user.click(formattedChoice);
    expect(screen.getByRole("tabpanel", { name: "Formatted JSON" })).toBeTruthy();
    formattedChoice.focus();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(originalChoice);
    expect(originalChoice.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps result navigation and recovers when another read starts", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const resultBytes = new TextEncoder().encode("healthy");
    const brokenResponse = readSuccess(resultBytes);
    const brokenCanonicalResult = { ...brokenResponse.canonicalResultBase64 };
    Object.defineProperty(brokenCanonicalResult, "encoded", {
      get() {
        throw new Error("Result renderer failed");
      }
    });
    Object.defineProperty(brokenResponse, "canonicalResultBase64", {
      value: brokenCanonicalResult
    });
    const props = {
      currentJobScope: JOB_SCOPE,
      listState: {
        status: "success",
        ...JOB_SCOPE,
        cursorHistory: [],
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      ...handlers
    };
    const panel = (readState: AnalysisResultReadState) => (
      <AnalysisResultsPanel {...props} readState={readState} />
    );
    const { rerender } = render(panel({ status: "idle" }));

    fireEvent.click(screen.getByRole("button", { name: /View result/ }));
    rerender(panel({
      status: "running",
      ...JOB_SCOPE,
      analysisResultRef: item.analysisResultRef
    }));
    rerender(panel({ status: "success", ...JOB_SCOPE, response: brokenResponse }));

    expect(screen.getByText("Result display could not be displayed.")).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("group", { name: "Result display" })
    );
    const retryButton = screen.getByRole("button", { name: /View result/ });
    expect(retryButton.hasAttribute("disabled")).toBe(false);

    rerender(panel({
      status: "running",
      ...JOB_SCOPE,
      analysisResultRef: item.analysisResultRef
    }));
    rerender(panel({
      status: "success",
      ...JOB_SCOPE,
      response: readSuccess(resultBytes)
    }));

    expect(screen.getByRole("region", { name: "Result content" })).toBeTruthy();
  });

  it("lists SMILES-like result text and depicts the selected candidate", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    depictSmiles.mockImplementationOnce((smiles, target) => {
      expect(smiles).toBe("c1ccccc1");
      expect(target.isConnected).toBe(true);
      expect(target.hasAttribute("aria-hidden")).toBe(false);
      return "drawn";
    });
    const canonicalText =
      '{"primary":"C1=CC=CC=C1","alternate":"N#CCCC","repeat":"C1=CC=CC=C1"}';
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(canonicalText))
        }}
        {...handlers}
      />
    );

    const resultContent = screen.getByRole("region", { name: "Result content" });
    const moleculeBrowser = screen.getByRole("region", {
      name: "Molecule browser"
    });
    expect(resultContent.contains(moleculeBrowser)).toBe(false);
    expect(screen.getAllByRole("button", { name: /Copy SMILES candidate/ }))
      .toHaveLength(3);
    const third = await screen.findByRole("button", {
      name: "3. C1=CC=CC=C1"
    });
    const first = screen.getByRole("button", { name: "1. C1=CC=CC=C1" });
    const second = screen.getByRole("button", { name: "2. N#CCCC" });
    expect(first.dataset.moleculeColor).toBe(third.dataset.moleculeColor);
    expect(second.dataset.moleculeColor).not.toBe(first.dataset.moleculeColor);
    expect(screen.getByText("2 distinct molecules shown")).toBeTruthy();
    const emptyPreview = moleculeBrowser.querySelector(
      ".molecule-depiction.molecule-depiction-empty[aria-hidden=\"true\"]"
    );
    expect(emptyPreview).not.toBeNull();
    expect(moleculeBrowser.querySelector(".molecule-depiction-placeholder"))
      .toBeNull();
    await user.click(screen.getByRole("button", { name: "Copy SMILES candidate 1" }));
    expect(writeText).toHaveBeenLastCalledWith("C1=CC=CC=C1");

    fireEvent.click(screen.getByRole("button", { name: "1. C1=CC=CC=C1" }));

    const drawing = screen.getByRole("status", {
      name: "Drawing structure"
    });
    expect(drawing.textContent).toBe("◌");
    expect(drawing.closest(".molecule-depiction-graphic")).toBeTruthy();
    expect(screen.queryByText("Drawing structure.")).toBeNull();

    await waitFor(() => expect(depictSmiles).toHaveBeenCalledOnce());
    expect(depictSmiles).toHaveBeenCalledWith(
      "c1ccccc1",
      expect.any(SVGSVGElement)
    );
    expect(screen.getByText("c1ccccc1")).toBeTruthy();
    expect(screen.getByRole("code", { name: "Molecular formula C6H6" }).textContent).toBe("C6H6");
    await user.click(screen.getByRole("button", { name: "Copy canonical SMILES" }));
    expect(writeText).toHaveBeenLastCalledWith("c1ccccc1");
    expect(screen.getByRole("img", { name: "Structure preview" })).toBeTruthy();
  });

  it("filters by subscript or carbon-count wildcard formulas and clears on Escape", async () => {
    const user = userEvent.setup();
    prepareSmiles.mockImplementationOnce(async (candidates: readonly string[]) =>
      candidates.map((smiles) => smiles === "N#CCCC"
        ? {
            smiles,
            formula: "C4H7N",
            withStereo: smiles,
            withoutStereo: smiles
          }
        : {
            smiles: "c1ccccc1",
            formula: "C6H6",
            withStereo: "benzene",
            withoutStereo: "benzene"
          })
    );
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("c1ccccc1 C1=CC=CC=C1 N#CCCC"))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    const grouping = screen.getByRole("combobox", {
      name: "Group candidates"
    });
    const information = screen.getByRole("img", { name: "About Molecule browser" });
    const tooltip = screen.getByRole("tooltip", { hidden: true });
    expect(information.getAttribute("aria-describedby")).toBe(tooltip.id);
    expect(tooltip.textContent).toContain(
      "Use explicit 1s when a formula could be read as SMILES"
    );
    expect(tooltip.textContent).toContain(
      "Grouping determines whether SMILES matches include stereochemistry"
    );
    expect(filter.getAttribute("placeholder")).toBe("Formula or SMILES");
    expect(filter.hasAttribute("aria-describedby")).toBe(false);
    expect(grouping.hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByText("Filter by molecular formula or SMILES")).toBeNull();
    expect(screen.queryByText("Group candidates")).toBeNull();
    await waitFor(() => {
      expect(screen.getByRole("button", {
        name: "1. c1ccccc1"
      }).dataset.moleculeColor).toBeDefined();
      expect(screen.getByRole("button", {
        name: "3. N#CCCC"
      }).dataset.moleculeColor).toBeDefined();
    });
    const firstColor = screen.getByRole("button", {
      name: "1. c1ccccc1"
    }).dataset.moleculeColor;
    await user.selectOptions(grouping, "stereo-identity");
    expect(screen.queryByText(/^Stereo identity ·/)).toBeNull();
    await user.type(filter, "C 6 *");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "1. c1ccccc1" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "2. C1=CC=CC=C1" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "3. N#CCCC" })).toBeNull();
      expect(screen.getByText("1 distinct molecule shown")).toBeTruthy();
      expect(screen.getByRole("button", {
        name: "1. c1ccccc1"
      }).dataset.moleculeColor).toBe(firstColor);
    });

    await user.keyboard("{Escape}");
    expect((filter as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "2. C1=CC=CC=C1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "3. N#CCCC" })).toBeTruthy();
    expect(screen.getByText("2 distinct molecules shown")).toBeTruthy();

    await user.type(filter, "C₆H₆");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "1. c1ccccc1" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "2. C1=CC=CC=C1" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "3. N#CCCC" })).toBeNull();
    });

    await user.clear(filter);
    await user.type(filter, "C 4 H 7 N");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "1. c1ccccc1" })).toBeNull();
      expect(screen.queryByRole("button", { name: /2\. C1=CC=CC=C1/ })).toBeNull();
      expect(screen.getByRole("button", {
        name: "3. N#CCCC"
      }).dataset.moleculeColor).toBe("0");
    });
  });

  it("matches structures by the grouping selector's stereo policy", async () => {
    const clockwise = "C[C@H](O)C(=O)O";
    const anticlockwise = "C[C@@H](O)C(=O)O";
    prepareSmiles.mockImplementationOnce(async (candidates: readonly string[]) =>
      candidates.map((smiles) => ({
        smiles,
        formula: smiles === "N#CCCC" ? "C4H7N" : "C3H6O3",
        withStereo: smiles === anticlockwise ? "lactic-anticlockwise" :
          smiles === clockwise ? "lactic-clockwise" : "nitrile",
        withoutStereo: smiles === "N#CCCC" ? "nitrile" : "lactic"
      }))
    );
    prepareSmilesFilter.mockResolvedValue({
      kind: "prepared",
      canonicalized: {
        smiles: clockwise,
        formula: "C3H6O3",
        withStereo: "lactic-clockwise",
        withoutStereo: "lactic"
      }
    });
    const user = userEvent.setup();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(
            `${clockwise} ${anticlockwise} N#CCCC`
          ))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    fireEvent.change(filter, { target: { value: clockwise } });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: `1. ${clockwise}` })).toBeTruthy();
      expect(screen.getByRole("button", { name: `2. ${anticlockwise}` })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "3. N#CCCC" })).toBeNull();
    });
    expect(screen.queryByText(/^Filtering by /)).toBeNull();

    const grouping = screen.getByRole("combobox", { name: "Group candidates" });
    await user.selectOptions(grouping, "stereo-identity");
    expect(screen.getByRole("button", { name: `1. ${clockwise}` })).toBeTruthy();
    expect(screen.queryByRole("button", { name: `2. ${anticlockwise}` })).toBeNull();

    await user.selectOptions(grouping, "none");
    expect(screen.getByRole("button", { name: `2. ${anticlockwise}` })).toBeTruthy();
  });

  it("uses formula precedence while allowing an explicit-bond structure spelling", async () => {
    prepareSmiles.mockImplementationOnce(async (candidates: readonly string[]) =>
      candidates.map((smiles) => smiles === "C1CCCCC1"
        ? {
            smiles,
            formula: "CH3NO",
            withStereo: "three-membered-ring",
            withoutStereo: "three-membered-ring"
          }
        : {
            smiles,
            formula: "C2NO2",
            withStereo: "formula-match",
            withoutStereo: "formula-match"
          })
    );
    prepareSmilesFilter.mockResolvedValue({
      kind: "prepared",
      canonicalized: {
        smiles: "C1ON1",
        formula: "CH3NO",
        withStereo: "three-membered-ring",
        withoutStereo: "three-membered-ring"
      }
    });
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("C1CCCCC1 N#CCCC"))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    fireEvent.change(filter, { target: { value: "C2NO2" } });
    expect(screen.queryByRole("button", { name: "1. C1CCCCC1" })).toBeNull();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();
    expect(screen.queryByText(/^Filtering by /)).toBeNull();
    expect(prepareSmilesFilter).not.toHaveBeenCalled();

    fireEvent.change(filter, { target: { value: "C2-N-O2" } });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "2. N#CCCC" })).toBeNull();
    });
    expect(screen.queryByText(/^Filtering by /)).toBeNull();
  });

  it("distinguishes invalid structure input from a valid structure with no matches", async () => {
    prepareSmiles.mockImplementationOnce(async (candidates: readonly string[]) =>
      candidates.map((smiles) => ({
        smiles,
        formula: smiles === "CCCC" ? "C4H10" : "C3H9N",
        withStereo: smiles,
        withoutStereo: smiles
      }))
    );
    prepareSmilesFilter.mockImplementation(async (smiles: string) => ({
      kind: "prepared",
      canonicalized: smiles === "C1CCC"
        ? undefined
        : {
            smiles,
            formula: "C3H8",
            withStereo: "propane",
            withoutStereo: "propane"
          }
    }));
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(JSON.stringify([
            { smiles: "CCCC" }, { smiles: "CCCN" }
          ])))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    fireEvent.change(filter, { target: { value: "C1CCC" } });
    expect(await screen.findByText(
      "Enter a valid molecular formula or complete SMILES."
    )).toBeTruthy();
    expect(filter.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("button", { name: "1. CCCC" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. CCCN" })).toBeTruthy();

    fireEvent.change(filter, { target: { value: "CCCO" } });
    expect(await screen.findByText("No matches.")).toBeTruthy();
    expect(filter.hasAttribute("aria-invalid")).toBe(false);
    expect(screen.queryByRole("button", { name: /^\d+\. / })).toBeNull();
    expect(screen.queryByText("0 distinct molecules shown")).toBeNull();
  });

  it("keeps neighboring groups distinct after filtering", async () => {
    const candidates = [
      "CCO", "CCN", "CCC", "CCF", "CCCl",
      "CCBr", "CCI", "CCS", "CCP"
    ];
    prepareSmiles.mockImplementationOnce(async (values: readonly string[]) =>
      values.map((smiles, index) => ({
        smiles,
        formula: index === 0 || index === 8 ? "C6H6" : "C7H8",
        withStereo: smiles,
        withoutStereo: smiles
      }))
    );
    const user = userEvent.setup();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(JSON.stringify(
            candidates.map((smiles) => ({ smiles }))
          )))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    await user.type(filter, "C6H6");

    const visibleCandidates = screen.getAllByRole("button", { name: /^\d+\. / });
    expect(visibleCandidates).toHaveLength(2);
    expect(visibleCandidates[0]!.dataset.moleculeColor).toBe("0");
    expect(visibleCandidates[1]!.dataset.moleculeColor).toBe("1");
  });

  it("colors candidates by the active grouping identity", async () => {
    prepareSmiles.mockImplementation(async (candidates: readonly string[]) =>
      candidates.map((smiles) => {
        if (smiles === "c1ccccc1" || smiles === "C1=CC=CC=C1") {
          return {
            smiles: "c1ccccc1",
            formula: "C6H6",
            withStereo: "ring",
            withoutStereo: "ring"
          };
        }
        if (smiles === "C[C@H](O)C(=O)O") {
          return {
            smiles,
            formula: "C3H6O3",
            withStereo: "clockwise",
            withoutStereo: "lactic"
          };
        }
        if (smiles === "C[C@@H](O)C(=O)O") {
          return {
            smiles,
            formula: "C3H6O3",
            withStereo: "anticlockwise",
            withoutStereo: "lactic"
          };
        }
        return {
          smiles,
          formula: smiles === "N#CCCC" ? "C4H7N" : "C2H3BrCl",
          withStereo: smiles,
          withoutStereo: smiles
        };
      }));
    const user = userEvent.setup();
    const resultText = [
      "c1ccccc1",
      "N#CCCC",
      "C1=CC=CC=C1",
      "C[C@H](O)C(=O)O",
      "BrC(Cl)C",
      "c1ccccc1",
      "C[C@@H](O)C(=O)O"
    ].join(" ");
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(resultText))
        }}
        {...handlers}
      />
    );

    const third = await screen.findByRole("button", {
      name: "3. C1=CC=CC=C1"
    });
    expect(screen.getByRole("button", {
      name: "6. c1ccccc1"
    })).toBeTruthy();
    const seventh = screen.getByRole("button", {
      name: "7. C[C@@H](O)C(=O)O"
    });
    expect(screen.queryByText(/[≡≈]/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Browser-parser match/ }))
      .toBeNull();
    for (const candidate of screen.getAllByRole("button", { name: /^\d+\. / })) {
      expect(candidate.textContent).not.toMatch(/#\d+\b/);
      expect(candidate.getAttribute("aria-label")).not.toMatch(/#\d+\b/);
    }
    expect(seventh.dataset.moleculeColor).toBe(
      screen.getByRole("button", {
        name: "4. C[C@H](O)C(=O)O"
      }).dataset.moleculeColor
    );
    expect(screen.getByText("5 distinct molecules shown")).toBeTruthy();

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Group candidates" }),
      "stereo-identity"
    );
    expect(screen.getByRole("button", {
      name: "7. C[C@@H](O)C(=O)O"
    }).dataset.moleculeColor).not.toBe(
      screen.getByRole("button", {
        name: "4. C[C@H](O)C(=O)O"
      }).dataset.moleculeColor
    );

    await user.click(third);

    expect(third.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", {
      name: "1. c1ccccc1"
    }).getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(depictSmiles).toHaveBeenCalledWith(
      "c1ccccc1",
      expect.any(SVGSVGElement)
    ));
  });

  it("merges visible occurrences into groups ordered by population", async () => {
    prepareSmiles.mockImplementation(async (candidates: readonly string[]) =>
      candidates.map((smiles) => {
        if (smiles === "N#CCCC") {
          return {
            smiles,
            formula: "C4H7N",
            withStereo: "nitrile",
            withoutStereo: "nitrile"
          };
        }
        const anticlockwise = smiles.includes("@@");
        return {
          smiles,
          formula: "C3H6O3",
          withStereo: anticlockwise ? "lactic-anticlockwise" : "lactic-clockwise",
          withoutStereo: "lactic"
        };
      })
    );
    const user = userEvent.setup();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode([
            "N#CCCC",
            "C[C@H](O)C(=O)O",
            "C[C@H](O)C(=O)O",
            "C[C@@H](O)C(=O)O"
          ].join(" ")))
        }}
        {...handlers}
      />
    );

    await screen.findByRole("button", {
      name: "3. C[C@H](O)C(=O)O"
    });
    const grouping = screen.getByRole("combobox", {
      name: "Group candidates"
    });
    const occurrenceOrder = () => screen.getAllByRole("button", {
      name: /^[1-4]\. /
    }).map((button) => Number.parseInt(button.textContent ?? "", 10));

    expect((grouping as HTMLSelectElement).value).toBe("stereo-isomerism");
    expect(occurrenceOrder()).toEqual([2, 3, 4, 1]);
    expect(screen.getAllByRole("region", { name: /Stereo-isomerism group/ }))
      .toHaveLength(2);

    await user.selectOptions(grouping, "stereo-identity");
    expect(occurrenceOrder()).toEqual([2, 3, 1, 4]);
    expect(screen.getAllByRole("region", { name: /Stereo identity group/ }))
      .toHaveLength(3);
    expect(screen.queryByText(/^Stereo identity ·/)).toBeNull();

    await user.selectOptions(grouping, "stereo-isomerism");
    expect(occurrenceOrder()).toEqual([2, 3, 4, 1]);
    expect(screen.getAllByRole("region", { name: /Stereo-isomerism group/ }))
      .toHaveLength(2);
    expect(screen.queryByText(/Stereoisomer family/)).toBeNull();
    expect(screen.getAllByRole("button", { name: /Copy SMILES candidate/ }))
      .toHaveLength(4);

    await user.selectOptions(grouping, "none");
    expect(occurrenceOrder()).toEqual([1, 2, 3, 4]);
  });

  it("never applies prepared identities to a replacement candidate source", async () => {
    const props = (resultText: string) => ({
      currentJobScope: JOB_SCOPE,
      listState: {
        status: "success" as const,
        ...JOB_SCOPE,
        cursorHistory: [],
        results: [item],
        nextCursor: null
      },
      readState: {
        status: "success" as const,
        ...JOB_SCOPE,
        response: readSuccess(new TextEncoder().encode(resultText))
      },
      ...handlers
    });
    const { rerender } = render(
      <AnalysisResultsPanel {...props(
        "C1=CC=CC=C1 N#CCCC C1=CC=CC=C1"
      )} />
    );
    const initialFirst = await screen.findByRole("button", {
      name: "1. C1=CC=CC=C1"
    });
    const initialThird = screen.getByRole("button", {
      name: "3. C1=CC=CC=C1"
    });
    expect(initialThird.dataset.moleculeColor)
      .toBe(initialFirst.dataset.moleculeColor);

    rerender(
      <AnalysisResultsPanel {...props("N#CCCC BrC(Cl)C C1CCCCC1")} />
    );

    await waitFor(() => {
      const replacementFirst = screen.getByRole("button", {
        name: "1. N#CCCC"
      });
      const replacementThird = screen.getByRole("button", {
        name: "3. C1CCCCC1"
      });
      expect(replacementFirst.dataset.moleculeColor).toBeDefined();
      expect(replacementThird.dataset.moleculeColor).not.toBe(
        replacementFirst.dataset.moleculeColor
      );
    });
  });

  it("keeps numbered candidates usable when browser chemistry preparation fails", async () => {
    prepareSmiles.mockRejectedValue(new Error("test Worker failure"));
    const user = userEvent.setup();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("C1CCCCC1 N#CCCC"))
        }}
        {...handlers}
      />
    );

    expect(await screen.findByText(
      "Browser chemistry tools are unavailable."
    )).toBeTruthy();
    expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();

    await user.type(screen.getByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    }), "C6H12");
    expect(screen.getByText(
      "Filtering is unavailable; all candidates are shown."
    )).toBeTruthy();
    expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();

    await user.clear(screen.getByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    }));
    await user.type(screen.getByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    }), "CCCC");
    await waitFor(() => expect(prepareSmilesFilter).toHaveBeenCalledTimes(1));
    expect(screen.getByText(
      "Filtering is unavailable; all candidates are shown."
    )).toBeTruthy();
    expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();
  });

  it("does not claim to filter while candidate preparation is pending", async () => {
    prepareSmiles.mockImplementationOnce(() => new Promise<never>(() => undefined));
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("C1CCCCC1 N#CCCC"))
        }}
        {...handlers}
      />
    );

    fireEvent.change(screen.getByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    }), { target: { value: "C6H12" } });

    expect(screen.getByText("Preparing candidates for filtering.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();
  });

  it("preserves candidates when SMILES filter preparation fails", async () => {
    prepareSmilesFilter.mockRejectedValue(new Error("test query Worker failure"));
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("C1CCCCC1 N#CCCC"))
        }}
        {...handlers}
      />
    );

    fireEvent.change(await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    }), { target: { value: "CCCC" } });

    expect(await screen.findByText(
      "Filtering is unavailable; all candidates are shown."
    )).toBeTruthy();
    expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();
  });

  it("explains when a valid SMILES is too long for browser filtering", async () => {
    prepareSmilesFilter.mockResolvedValue({ kind: "not-admitted" });
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("C1CCCCC1 N#CCCC"))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    fireEvent.change(filter, { target: { value: "C".repeat(257) } });

    expect(await screen.findByText(
      "This SMILES is too long for browser filtering; all candidates are shown."
    )).toBeTruthy();
    expect(filter.hasAttribute("aria-invalid")).toBe(false);
    expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();
  });

  it("aborts and ignores an older SMILES query that settles last", async () => {
    let resolveFirst!: (value: {
      smiles: string;
      formula: string;
      withStereo: string;
      withoutStereo: string;
    }) => void;
    let resolveSecond!: typeof resolveFirst;
    const first = new Promise<Parameters<typeof resolveFirst>[0]>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<Parameters<typeof resolveSecond>[0]>((resolve) => {
      resolveSecond = resolve;
    });
    const signals: AbortSignal[] = [];
    prepareSmilesFilter.mockImplementation((smiles: string, signal: AbortSignal) => {
      signals.push(signal);
      return (smiles === "CCCC" ? first : second).then((canonicalized) => ({
        kind: "prepared",
        canonicalized
      }));
    });
    prepareSmiles.mockImplementationOnce(async (candidates: readonly string[]) =>
      candidates.map((smiles) => ({
        smiles,
        formula: smiles === "CCCC" ? "C4H10" : "C3H9N",
        withStereo: smiles,
        withoutStereo: smiles
      }))
    );
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(JSON.stringify([
            { smiles: "CCCC" }, { smiles: "CCCN" }
          ])))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    fireEvent.change(filter, { target: { value: "CCCC" } });
    await waitFor(() => expect(prepareSmilesFilter).toHaveBeenCalledTimes(1));
    fireEvent.change(filter, { target: { value: "CCCN" } });
    await waitFor(() => expect(prepareSmilesFilter).toHaveBeenCalledTimes(2));
    expect(signals[0]?.aborted).toBe(true);

    resolveSecond({
      smiles: "CCCN",
      formula: "C3H9N",
      withStereo: "CCCN",
      withoutStereo: "CCCN"
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "1. CCCC" })).toBeNull();
      expect(screen.getByRole("button", { name: "2. CCCN" })).toBeTruthy();
    });

    resolveFirst({
      smiles: "CCCC",
      formula: "C4H10",
      withStereo: "CCCC",
      withoutStereo: "CCCC"
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "1. CCCC" })).toBeNull();
      expect(screen.getByRole("button", { name: "2. CCCN" })).toBeTruthy();
    });
  });

  it("keeps an active SMILES filter through surrounding-whitespace edits", async () => {
    prepareSmiles.mockImplementationOnce(async (candidates: readonly string[]) =>
      candidates.map((smiles) => ({
        smiles,
        formula: smiles === "CCCC" ? "C4H10" : "C3H9N",
        withStereo: smiles,
        withoutStereo: smiles
      }))
    );
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(JSON.stringify([
            { smiles: "CCCC" }, { smiles: "CCCN" }
          ])))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    fireEvent.change(filter, { target: { value: "CCCC" } });
    await waitFor(() => {
      expect(prepareSmilesFilter).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: "1. CCCC" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "2. CCCN" })).toBeNull();
    });

    fireEvent.change(filter, { target: { value: " CCCC " } });

    expect(prepareSmilesFilter).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Preparing the SMILES filter.")).toBeNull();
    expect(screen.getByRole("button", { name: "1. CCCC" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "2. CCCN" })).toBeNull();
  });

  it("clears and cancels a pending filter when the result source changes", async () => {
    let resolveQuery!: (value: {
      smiles: string;
      formula: string;
      withStereo: string;
      withoutStereo: string;
    }) => void;
    const query = new Promise<Parameters<typeof resolveQuery>[0]>((resolve) => {
      resolveQuery = resolve;
    });
    let querySignal: AbortSignal | undefined;
    prepareSmilesFilter.mockImplementation((_smiles: string, signal: AbortSignal) => {
      querySignal = signal;
      return query.then((canonicalized) => ({ kind: "prepared", canonicalized }));
    });
    prepareSmiles.mockImplementation(async (candidates: readonly string[]) =>
      candidates.map((smiles) => ({
        smiles,
        formula: "C4H10",
        withStereo: smiles,
        withoutStereo: smiles
      }))
    );
    const { rerender } = render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(JSON.stringify([
            { smiles: "CCCC" }, { smiles: "CCCN" }
          ])))
        }}
        {...handlers}
      />
    );

    const filter = await screen.findByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    });
    fireEvent.change(filter, { target: { value: "CCCC" } });
    await waitFor(() => expect(prepareSmilesFilter).toHaveBeenCalledTimes(1));

    rerender(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(JSON.stringify([
            { smiles: "CCCO" }, { smiles: "CCCF" }
          ])))
        }}
        {...handlers}
      />
    );

    await waitFor(() => expect((filter as HTMLInputElement).value).toBe(""));
    expect(querySignal?.aborted).toBe(true);
    resolveQuery({
      smiles: "CCCC",
      formula: "C4H10",
      withStereo: "CCCC",
      withoutStereo: "CCCC"
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "1. CCCO" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "2. CCCF" })).toBeTruthy();
    });
  });

  it("keeps malformed candidates through no-op filters and explains depiction failure", async () => {
    const user = userEvent.setup();
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(
            `Candidate ${UNPARSED_SMILES}`
          ))
        }}
        {...handlers}
      />
    );

    const malformed = await screen.findByRole("button", {
      name: `1. ${UNPARSED_SMILES} Not compared`
    });
    expect(malformed.hasAttribute("data-molecule-color")).toBe(false);
    await user.type(screen.getByRole("searchbox", {
      name: "Filter by molecular formula or SMILES"
    }), "*");
    expect(screen.getByRole("button", {
      name: `1. ${UNPARSED_SMILES} Not compared`
    })).toBe(malformed);
    await user.click(malformed);

    expect(screen.getByText(
      "Distinct molecule count unavailable; 1 candidate not compared"
    )).toBeTruthy();
    const failureMessage = await screen.findByText(
      "This candidate could not be prepared for drawing."
    );
    expect(failureMessage.closest(
      ".molecule-depiction.molecule-depiction-placeholder"
    ))
      .not.toBeNull();
    expect(failureMessage.closest(".molecule-depiction-empty")).toBeNull();
    expect(screen.queryByRole("img", { name: "Structure preview" })).toBeNull();
  });

  it("keeps the selected structure preview visible while preparation is pending", async () => {
    prepareSmiles.mockImplementationOnce(() => new Promise<never>(() => undefined));
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("C1CCCCC1"))
        }}
        {...handlers}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "1. C1CCCCC1" }));

    const preparationStatus = screen.getByRole("status", {
      name: "Preparing structure"
    });
    expect(preparationStatus.closest(
      ".molecule-depiction.molecule-depiction-placeholder"
    )).not.toBeNull();
    expect(preparationStatus.closest(".molecule-depiction-empty")).toBeNull();
  });

  it("reports depiction machinery failures without blaming the candidate", async () => {
    const user = userEvent.setup();
    depictSmiles.mockImplementation((_smiles: string, _target: SVGSVGElement) => {
      throw new Error("test renderer failure");
    });
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("Candidate C1CCCCC1"))
        }}
        {...handlers}
      />
    );

    await user.click(await screen.findByRole("button", {
      name: "1. C1CCCCC1"
    }));

    expect(await screen.findByText(
      "The structure preview could not be loaded."
    )).toBeTruthy();
    expect(screen.queryByText(
      "This candidate could not be prepared for drawing."
    )).toBeNull();
    const image = screen.queryByRole("img", { name: "Structure preview" });
    expect(image).toBeNull();
    expect(document.querySelector(".molecule-depiction-graphic svg")).toBeNull();
  });

  it("refuses a candidate that is too large for safe browser depiction", async () => {
    const user = userEvent.setup();
    const oversized = "C".repeat(1_025);
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(oversized))
        }}
        {...handlers}
      />
    );

    const candidate = await screen.findByRole("button", {
      name: `1. ${oversized} Not compared`
    });
    expect(candidate.querySelector("code")?.getAttribute("title")).toBe(oversized);
    await user.click(screen.getByRole("button", { name: "Copy SMILES candidate 1" }));
    expect(writeText).toHaveBeenCalledWith(oversized);
    await user.click(candidate);

    expect(await screen.findByText(
      "This candidate could not be prepared for drawing."
    )).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Structure preview" })).toBeNull();
  });

  it("downloads the exact API result bytes with a deterministic safe filename", async () => {
    const { unmount } = render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{ status: "success", ...JOB_SCOPE, response: readSuccess(new Uint8Array([0xff, 0x00])) }}
        {...handlers}
      />
    );
    expect(screen.getByText("Preview unavailable")).toBeTruthy();
    expect(screen.getByText(/not valid UTF-8 text/)).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByLabelText("Text preview")).toBeNull();
    expect(screen.queryByLabelText("Formatted JSON preview")).toBeNull();
    const download = screen.getByRole("link", { name: "Download result bytes" }) as HTMLAnchorElement;
    expect(download.download).toMatch(/^analysis_result-sha256-[a-f0-9]+--nmr.result.v1\.bin$/);
    expect(new Uint8Array(await readBlob(createdBlob!))).toEqual(new Uint8Array([0xff, 0x00]));
    unmount();
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:result-bytes");
  });

  it("never reuses a prior download link for different result bytes", async () => {
    const firstBytes = new TextEncoder().encode('{"first":1}');
    const secondBytes = new TextEncoder().encode('{"second":2}');
    const createdBlobs: Blob[] = [];
    vi.mocked(URL.createObjectURL).mockImplementation((value) => {
      if (!(value instanceof Blob)) throw new Error("Expected a result Blob.");
      const blob = value;
      createdBlobs.push(blob);
      return `blob:result-bytes-${createdBlobs.length}`;
    });
    const props = {
      currentJobScope: JOB_SCOPE,
      listState: {
        status: "success",
        ...JOB_SCOPE,
        cursorHistory: [],
        results: [item],
        nextCursor: null
      } satisfies AnalysisResultListState,
      ...handlers
    };
    const { rerender } = render(
      <AnalysisResultsPanel
        {...props}
        readState={{ status: "success", ...JOB_SCOPE, response: readSuccess(firstBytes) }}
      />
    );
    await userEvent.setup().click(screen.getByRole("tab", { name: "Text" }));
    expect(screen.getByRole("tab", { name: "Text" }).getAttribute("aria-selected")).toBe("true");
    const firstLink = screen.getByRole("link", {
      name: "Download result bytes"
    });
    expect(firstLink.getAttribute("href")).toBe("blob:result-bytes-1");

    rerender(
      <AnalysisResultsPanel
        {...props}
        readState={{ status: "success", ...JOB_SCOPE, response: readSuccess(firstBytes) }}
      />
    );
    expect(screen.getByRole("tab", { name: "Text" }).getAttribute("aria-selected")).toBe("true");

    rerender(
      <AnalysisResultsPanel
        {...props}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(secondBytes, {
            analysisResultRef: resultRef("c".repeat(64)),
            resultFingerprint: fingerprint("d".repeat(64))
          })
        }}
      />
    );

    const secondLink = screen.getByRole("link", {
      name: "Download result bytes"
    });
    expect(secondLink).not.toBe(firstLink);
    expect(secondLink.getAttribute("href")).toBe("blob:result-bytes-2");
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:result-bytes-1");
    expect(screen.getByRole("tab", { name: "Formatted JSON" }).getAttribute("aria-selected")).toBe("true");
  });

  it("states when result-byte downloads are unsupported", () => {
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: undefined
    });
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new Uint8Array([0xff, 0x00]))
        }}
        {...handlers}
      />
    );

    expect(
      screen.getByText(
        "Downloading result bytes is not supported by this browser."
      )
    ).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Download result bytes" })
    ).toBeNull();
  });

  it("does not allocate a result download URL without a release capability", () => {
    const createObjectUrl = vi.mocked(URL.createObjectURL);
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: undefined
    });
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new Uint8Array([0xff, 0x00]))
        }}
        {...handlers}
      />
    );

    expect(createObjectUrl).not.toHaveBeenCalled();
    expect(screen.getByText(
      "Downloading result bytes is not supported by this browser."
    )).toBeTruthy();
  });

  it("keeps result content visible when Blob URL allocation fails", () => {
    vi.mocked(URL.createObjectURL).mockImplementation(() => {
      throw new DOMException("Blob URL allocation denied.", "NotSupportedError");
    });
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("plain result text"))
        }}
        {...handlers}
      />
    );

    expect(screen.getByLabelText("Text preview").textContent).toBe("plain result text");
    expect(screen.getByText(
      "Downloading result bytes is not supported by this browser."
    )).toBeTruthy();
  });
});

function readSuccess(
  bytes: Uint8Array,
  overrides: Partial<JobAnalysisResultReadSuccess> = {}
): JobAnalysisResultReadSuccess {
  return {
    schemaId: JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID,
    jobRef: JOB_REF,
    analysisResultRef: RESULT_REF,
    executionAttemptRef: ATTEMPT_REF,
    providerRef: item.providerRef,
    resultSchemaId: testResultSchemaId("nmr.result.v1"),
    resultFingerprint: item.resultFingerprint,
    resultByteLength: bytes.byteLength,
    createdAt: item.createdAt,
    canonicalResultBase64: testCanonicalBase64(btoa(
      Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")
    )),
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
