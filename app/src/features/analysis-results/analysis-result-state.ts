import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { AnalysisResultListCursorToken } from "../../api/list-cursor-token";

type AnalysisResultFailure = {
  status: "error";
  message: string;
  results: AnalysisResultListItem[];
  retryCursor?: AnalysisResultListCursorToken;
};

export type AnalysisResultListState =
  | { status: "idle" }
  | {
      status: "running";
      results: AnalysisResultListItem[];
      loadingMore: boolean;
      loadingCursor?: AnalysisResultListCursorToken;
    }
  | {
      status: "success";
      results: AnalysisResultListItem[];
      nextCursor: AnalysisResultListCursorToken | null;
    }
  | AnalysisResultFailure;

export type AnalysisResultReadState =
  | { status: "idle" }
  | { status: "running"; analysisResultRef: AnalysisResultRef }
  | { status: "success"; response: JobAnalysisResultReadSuccess }
  | { status: "error"; item: AnalysisResultListItem; message: string };

export function admitAnalysisResultRead(
  state: AnalysisResultListState,
  candidate: AnalysisResultListItem
): AnalysisResultListItem | undefined {
  if (
    state.status === "idle" ||
    (state.status === "running" && !state.loadingMore)
  ) {
    return undefined;
  }
  return state.results.find((item) =>
    sameAnalysisResultItem(item, candidate)
  );
}

export function sameAnalysisResultItem(
  left: AnalysisResultListItem,
  right: AnalysisResultListItem
): boolean {
  return (
    left.analysisResultRef === right.analysisResultRef &&
    left.providerRef === right.providerRef &&
    left.resultSchemaId === right.resultSchemaId &&
    left.resultFingerprint === right.resultFingerprint &&
    left.resultByteLength === right.resultByteLength &&
    left.createdAt === right.createdAt
  );
}
