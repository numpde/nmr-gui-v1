import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobRef } from "../../api/job-ref";
import type { AnalysisResultListCursorToken } from "../../api/list-cursor-token";

type AnalysisResultFailure = {
  status: "error";
  jobRef: JobRef;
  message: string;
  results: AnalysisResultListItem[];
  retryCursor?: AnalysisResultListCursorToken;
};

export type AnalysisResultListState =
  | { status: "idle" }
  | {
      status: "running";
      jobRef: JobRef;
      results: AnalysisResultListItem[];
      loadingMore: boolean;
      loadingCursor?: AnalysisResultListCursorToken;
    }
  | {
      status: "success";
      jobRef: JobRef;
      results: AnalysisResultListItem[];
      nextCursor: AnalysisResultListCursorToken | null;
    }
  | AnalysisResultFailure;

export type AnalysisResultReadState =
  | { status: "idle" }
  | {
      status: "running";
      jobRef: JobRef;
      analysisResultRef: AnalysisResultRef;
    }
  | { status: "success"; response: JobAnalysisResultReadSuccess }
  | {
      status: "error";
      jobRef: JobRef;
      item: AnalysisResultListItem;
      message: string;
    };

export type AnalysisResultReadTarget = Readonly<{
  jobRef: JobRef;
  item: AnalysisResultListItem;
}>;

export type AnalysisResultPageTarget = Readonly<{
  jobRef: JobRef;
  cursor: AnalysisResultListCursorToken;
}>;

export function admitAnalysisResultPage(
  state: AnalysisResultListState,
  selectedJobRef: JobRef | null,
  candidate: AnalysisResultPageTarget
): AnalysisResultPageTarget | undefined {
  if (
    state.status === "idle" ||
    state.status === "running" ||
    state.jobRef !== selectedJobRef ||
    candidate.jobRef !== state.jobRef
  ) {
    return undefined;
  }
  const cursor = state.status === "success"
    ? state.nextCursor
    : state.retryCursor;
  return cursor === candidate.cursor
    ? { jobRef: state.jobRef, cursor }
    : undefined;
}

export function admitAnalysisResultRead(
  state: AnalysisResultListState,
  selectedJobRef: JobRef | null,
  candidate: AnalysisResultReadTarget
): AnalysisResultReadTarget | undefined {
  if (
    state.status === "idle" ||
    state.jobRef !== selectedJobRef ||
    candidate.jobRef !== state.jobRef ||
    (state.status === "running" && !state.loadingMore)
  ) {
    return undefined;
  }
  const item = state.results.find((known) =>
    sameAnalysisResultItem(known, candidate.item)
  );
  return item === undefined ? undefined : { jobRef: state.jobRef, item };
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
