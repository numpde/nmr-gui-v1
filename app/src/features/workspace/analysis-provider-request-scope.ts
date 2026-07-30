import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import type { AnalysisKindSelectionTarget } from "./analysis-kind-discovery-state";

export type AnalysisProviderRequestScope = Readonly<ProjectRequestScope & {
  analysisKindRef: AnalysisKindRef;
}>;

export function sameAnalysisProviderRequestScope(
  left: AnalysisProviderRequestScope,
  right: AnalysisProviderRequestScope
): boolean {
  return sameProjectRequestScope(left, right) &&
    left.analysisKindRef === right.analysisKindRef;
}

export function admittedAnalysisProviderRequestScope(
  projectScope: ProjectRequestScope | undefined,
  selection: AnalysisKindSelectionTarget | undefined
): AnalysisProviderRequestScope | undefined {
  return projectScope !== undefined &&
    selection !== undefined &&
    selection.selection !== null &&
    sameProjectRequestScope(projectScope, selection.scope)
      ? Object.freeze({
          ...projectScope,
          analysisKindRef: selection.selection
        })
      : undefined;
}
