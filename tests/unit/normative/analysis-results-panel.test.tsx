// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JOB_ANALYSIS_RESULT_READ_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import type { AnalysisResultListItem } from "../../../src/api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../../src/api/job-analysis-result-read";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireProviderRef } from "../../../src/api/provider-ref";
import { requireAnalysisResultRef } from "../../../src/api/analysis-result-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import { requireProjectRef } from "../../../src/api/project-ref";
import { testAnalysisResultListCursor } from "../helpers/list-cursor-token";
import { testResultSchemaId } from "../helpers/result-schema-id";
import { testCanonicalBase64 } from "../helpers/canonical-base64";
import {
  AnalysisResultsPanel
} from "../../../src/features/workspace/AnalysisResultsPanel";
import {
  type AnalysisResultListState,
  type AnalysisResultReadState
} from "../../../src/features/workspace/analysis-result-state";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";

const depictSmiles = vi.hoisted(() => vi.fn());
const prepareSmiles = vi.hoisted(() => vi.fn());
vi.mock(
  "../../../src/features/workspace/result-presentation/smiles-depiction-runtime",
  () => ({ depictSmiles })
);
vi.mock(
  "../../../src/features/workspace/result-presentation/smiles-preparation-runtime",
  () => ({ prepareSmiles })
);

const resultRef = (hex: string) =>
  requireAnalysisResultRef("test AnalysisResult reference", `analysis_result:sha256:${hex}`);
const fingerprint = (hex: string) =>
  requireSha256Fingerprint("test fingerprint", `sha256:${hex}`);
const RESULT_REF = resultRef("a".repeat(64));
const JOB_REF = requireJobRef("test Job reference", "job:one");
const UNPARSED_SMILES = "C(C)(C)(C";
const JOB_SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: "principal:owner",
  projectRef: requireProjectRef("test Project reference", "project:alpha"),
  jobRef: JOB_REF
} satisfies JobRequestScope;
const item: AnalysisResultListItem = {
  analysisResultRef: RESULT_REF,
  providerRef: requireProviderRef("test provider reference", "provider:one"),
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

beforeEach(() => {
  prepareSmiles.mockReset();
  prepareSmiles.mockImplementation(async (candidates: readonly string[]) =>
    candidates.map((smiles) => (
      smiles === UNPARSED_SMILES || smiles.length > 256
    )
      ? undefined
      : {
          smiles: smiles === "C1=CC=CC=C1" ? "c1ccccc1" : smiles,
          withStereo: smiles,
          withoutStereo: smiles
        }));
  depictSmiles.mockReset();
  depictSmiles.mockImplementation((smiles: string, target: SVGSVGElement) => {
    if (smiles.length > 1_024) return "too-large";
    if (smiles === UNPARSED_SMILES) return "parser-rejected";
    target.appendChild(
      document.createElementNS("http://www.w3.org/2000/svg", "path")
    );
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
});

describe("AnalysisResultsPanel", () => {
  it("keeps a blocked refresh reachable and explains why it cannot run", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    render(
      <AnalysisResultsPanel
        currentJobScope={undefined}
        listState={{ status: "idle" }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
        onRefresh={onRefresh}
      />
    );
    const refresh = screen.getByRole("button", { name: "Refresh results" });
    expect(refresh.getAttribute("aria-disabled")).toBe("true");
    expect(refresh.getAttribute("aria-describedby"))
      .toBe(screen.getByText("Select a Job to inspect its results.").id);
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
        disabled={false}
        {...handlers}
      />
    );
    expect(screen.getByText("No results yet.")).toBeTruthy();
    expect(screen.queryByText(/complete|running/i)).toBeNull();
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
        disabled={false}
        {...handlers}
        onLoadMore={onLoadMore}
      />
    );
    expect(screen.getByText("provider:one")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry results" }));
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
        disabled={false}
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
        disabled={false}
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
        disabled={false}
        {...handlers}
        onOpen={onOpen}
      />
    );
    const refresh = screen.getByRole("button", { name: "Refresh results" });
    expect((refresh as HTMLButtonElement).disabled).toBe(true);
    expect(refresh.getAttribute("aria-busy")).toBe("true");
    expect(
      screen.getByText("Refreshing results; 1 already shown.")
    ).toBeTruthy();
    const open = screen.getByRole("button", { name: /View result/ }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    await user.click(open);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("does not describe an initial failed refresh as an empty success", () => {
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "error", cause: "request-failure", ...JOB_SCOPE, cursorHistory: [], results: [], message: "Refresh failed." }}
        readState={{ status: "idle" }}
        disabled={false}
        {...handlers}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Refresh failed.");
    expect(screen.queryByText("No results yet.")).toBeNull();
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
        disabled={false}
        {...handlers}
        onRefresh={onRefresh}
        onLoadMore={onLoadMore}
      />
    );

    expect(screen.queryByText("Results page failed.")).toBeNull();
    expect(screen.queryByText("provider:one")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry results" })).toBeNull();
    expect(screen.getByText("Results have not been checked.")).toBeTruthy();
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
        disabled={false}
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
        disabled={false}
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

  it("holds failed-read recovery while the selected Job is revalidated", async () => {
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
      readState: {
        status: "error",
        ...JOB_SCOPE,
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
    expect(onOpen).toHaveBeenCalledWith({ scope: JOB_SCOPE, item });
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
      disabled: false,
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
      screen.getByRole("region", { name: "Result content" })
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
      disabled: false,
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
        disabled={false}
        {...handlers}
      />
    );
    expect(screen.getByText(/SHA-256 and size match the API/)).toBeTruthy();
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

  it("lists SMILES-like result text and depicts the selected candidate", async () => {
    depictSmiles.mockImplementationOnce((smiles, target) => {
      expect(smiles).toBe("c1ccccc1");
      expect(target.isConnected).toBe(true);
      expect(target.hasAttribute("aria-hidden")).toBe(false);
      target.appendChild(
        document.createElementNS("http://www.w3.org/2000/svg", "path")
      );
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
        disabled={false}
        {...handlers}
      />
    );

    const resultContent = screen.getByRole("region", { name: "Result content" });
    const postprocessing = screen.getByRole("region", { name: "Browser tools" });
    expect(resultContent.contains(postprocessing)).toBe(false);
    const candidates = screen.getAllByRole("button", { name: /C1=CC=CC=C1|N#CCCC/ });
    expect(candidates).toHaveLength(3);
    expect(postprocessing.textContent).toContain("Select a candidate to draw it.");
    expect(await screen.findByRole("button", {
      name: /3\. C1=CC=CC=C1 Browser parser match, including specified stereochemistry: #1/
    })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "1. C1=CC=CC=C1" }));

    const drawing = screen.getByRole("status", {
      name: "Drawing structure"
    });
    expect(drawing.textContent).toBe("⌛︎");
    expect(drawing.closest(".molecule-depiction-canvas")).toBeTruthy();
    expect(screen.queryByText("Drawing structure.")).toBeNull();

    await waitFor(() => expect(depictSmiles).toHaveBeenCalledOnce());
    expect(depictSmiles).toHaveBeenCalledWith(
      "c1ccccc1",
      expect.any(SVGSVGElement)
    );
    expect(screen.getByText("c1ccccc1")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Structure preview" })).toBeTruthy();
  });

  it("numbers occurrences and distinguishes stereo-aware from stereoless matches", async () => {
    prepareSmiles.mockImplementation(async (candidates: readonly string[]) =>
      candidates.map((smiles) => {
        if (smiles === "c1ccccc1" || smiles === "C1=CC=CC=C1") {
          return {
            smiles: "c1ccccc1",
            withStereo: "ring",
            withoutStereo: "ring"
          };
        }
        if (smiles === "C[C@H](O)C(=O)O") {
          return {
            smiles,
            withStereo: "clockwise",
            withoutStereo: "lactic"
          };
        }
        if (smiles === "C[C@@H](O)C(=O)O") {
          return {
            smiles,
            withStereo: "anticlockwise",
            withoutStereo: "lactic"
          };
        }
        return { smiles, withStereo: smiles, withoutStereo: smiles };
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
        disabled={false}
        {...handlers}
      />
    );

    const third = await screen.findByRole("button", {
      name: /3\. C1=CC=CC=C1 Browser parser match, including specified stereochemistry: #1/
    });
    expect(third.textContent).toContain("≡ #1");
    expect(screen.getByRole("button", {
      name: /6\. c1ccccc1 Browser parser match, including specified stereochemistry: #1, #3/
    })).toBeTruthy();
    const seventh = screen.getByRole("button", {
      name: /7\. C\[C@@H\]\(O\)C\(=O\)O Browser parser match when stereochemistry is ignored: #4/
    });
    expect(seventh.textContent).toContain("≈ #4");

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

  it("never applies comparison results to a replacement candidate source", async () => {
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
      disabled: false,
      ...handlers
    });
    const { rerender } = render(
      <AnalysisResultsPanel {...props(
        "C1=CC=CC=C1 N#CCCC C1=CC=CC=C1"
      )} />
    );
    expect(await screen.findByRole("button", {
      name: /3\. C1=CC=CC=C1 Browser parser match/
    })).toBeTruthy();

    rerender(
      <AnalysisResultsPanel {...props("N#CCCC BrC(Cl)C C1CCCCC1")} />
    );

    expect(screen.queryByRole("button", {
      name: /Browser parser match/
    })).toBeNull();
    await waitFor(() => expect(
      screen.getAllByRole("button", { name: /^[1-3]\. / })
    ).toHaveLength(3));
  });

  it("keeps numbered candidates usable when structure comparison fails", async () => {
    prepareSmiles.mockRejectedValue(new Error("test Worker failure"));
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode("C1CCCCC1 N#CCCC"))
        }}
        disabled={false}
        {...handlers}
      />
    );

    expect(await screen.findByText(
      "Browser chemistry tools are unavailable."
    )).toBeTruthy();
    expect(screen.getByRole("button", { name: "1. C1CCCCC1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2. N#CCCC" })).toBeTruthy();
  });

  it("keeps malformed SMILES-like candidates and explains depiction failure", async () => {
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
        disabled={false}
        {...handlers}
      />
    );

    await user.click(await screen.findByRole("button", {
      name: `1. ${UNPARSED_SMILES} Not compared`
    }));

    expect(await screen.findByText(
      "This candidate could not be prepared for drawing."
    )).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Structure preview" })).toBeNull();
  });

  it("reports depiction machinery failures without blaming the candidate", async () => {
    const user = userEvent.setup();
    depictSmiles.mockImplementation((_smiles: string, target: SVGSVGElement) => {
      target.appendChild(
        document.createElementNS("http://www.w3.org/2000/svg", "path")
      );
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
        disabled={false}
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
    expect(document.querySelector(".molecule-depiction svg")).toBeNull();
  });

  it("refuses a candidate that is too large for safe browser depiction", async () => {
    const user = userEvent.setup();
    const oversized = "C".repeat(1_025);
    render(
      <AnalysisResultsPanel
        currentJobScope={JOB_SCOPE}
        listState={{ status: "success", ...JOB_SCOPE, cursorHistory: [], results: [item], nextCursor: null }}
        readState={{
          status: "success",
          ...JOB_SCOPE,
          response: readSuccess(new TextEncoder().encode(oversized))
        }}
        disabled={false}
        {...handlers}
      />
    );

    await user.click(await screen.findByRole("button", {
      name: `1. ${oversized} Not compared`
    }));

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
        disabled={false}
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
      disabled: false,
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
        disabled={false}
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
        disabled={false}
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
        disabled={false}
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
