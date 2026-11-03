import { forwardRef } from "react";
import { render } from "@testing-library/react";
import { ColumnWorkspaceView } from "../../../src/features/workspace/ColumnWorkspace";
import type { CredentialImportViewHandle } from "../../../src/features/workspace/credential-import-view";
import type { WorkspaceViewProps } from "../../../src/features/workspace/workspace-view";
import type { WorkspacePorts } from "../../../src/features/workspace/workspace-ports";
import type { ApiRuntimeConfig } from "../../../src/config/runtime-config";
import { FeatureErrorBoundary } from "../../../src/ui/FeatureErrorBoundary";
import { Workspace } from "./workspace-ports";

/** Observe root-owned state while exercising the actual current presentation. */
export function renderObservedWorkspace(
  workspacePorts: Partial<WorkspacePorts> = {},
  runtimeConfig: ApiRuntimeConfig = { nmrApiOrigin: "https://api.example.test" }
) {
  let current: WorkspaceViewProps | undefined;
  let failPresentation = false;
  const Presentation = forwardRef<CredentialImportViewHandle, WorkspaceViewProps>(
    function Presentation(props, ref) {
      if (failPresentation) throw new Error("Injected presentation failure.");
      return <ColumnWorkspaceView {...props} ref={ref} />;
    }
  );
  const View = forwardRef<CredentialImportViewHandle, WorkspaceViewProps>(
    function ObservedView(props, ref) {
      current = props;
      return <FeatureErrorBoundary label="Workspace view"><Presentation {...props} ref={ref} /></FeatureErrorBoundary>;
    }
  );
  const view = render(<Workspace runtimeConfig={runtimeConfig}
    workspacePorts={workspacePorts} view={View} />);
  return {
    ...view,
    failPresentation() {
      failPresentation = true;
      view.rerender(<Workspace runtimeConfig={runtimeConfig} workspacePorts={workspacePorts} view={View} />);
    },
    restorePresentation() { failPresentation = false; },
    rerenderOrigin(nmrApiOrigin: string) {
      view.rerender(<Workspace runtimeConfig={{ nmrApiOrigin }}
        workspacePorts={workspacePorts} view={View} />);
    },
    get current() {
      if (current === undefined) throw new Error("Workspace did not render.");
      return current;
    }
  };
}
