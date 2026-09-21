// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ColumnProviderSelectionRecovery } from "../../../src/features/workspace/ColumnProviderSelectionRecovery";
import { columnJobProviderSelection } from "../../../src/features/workspace/column-job-provider-selection";
import { jobProviderSelectionPanelModel } from "../../../src/features/workspace/job-provider-selection-panel-model";
import { requireJobRef } from "../../../src/api/job-ref";
import { principalRef, projectRef } from "../helpers/public-api-refs";

afterEach(cleanup);

it("identifies the original Provider recovery authority even with no selected Job or a failed readback", () => {
  const scope = { apiOrigin: "https://original.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:original"), projectRef: projectRef("project:original"),
    jobRef: requireJobRef("original Job", "job:original") };
  const selection = columnJobProviderSelection(jobProviderSelectionPanelModel({
    state: { workflow: { status: "idle" }, recovery: { status: "unconfirmed", scope,
      intendedProviderRefs: [], outcome: { message: "The provider update may have been saved." },
      lastReadFailure: { message: "API unavailable." } } },
    selection: {}, availableProviders: [], mutationDisabledReason: "Job details are unavailable."
  }), { kind: "complete", providers: [] }, { beginEditAllowed: false, showJobMembership: false });
  render(<ColumnProviderSelectionRecovery recovery={selection.recovery} jobDisplayed={selection.visible} />);
  expect(screen.getByText("Previous Job’s provider update unconfirmed")).toBeTruthy();
  expect(screen.getByText(/Open Details for the Job, API and Project/)).toBeTruthy();
  expect(screen.getByText("The provider update may have been saved.")).toBeTruthy();
  expect(screen.getByText(/Could not check the saved providers: API unavailable/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Provider recovery" }));
  for (const ref of [scope.jobRef, scope.projectRef, scope.principalRef]) {
    expect(screen.getByLabelText(ref)).toBeTruthy();
  }
  expect(screen.getByText(scope.apiOrigin)).toBeTruthy();
  expect(screen.getByText(/Use this API and a credential authorized for this Project, then select this Job/)).toBeTruthy();
});
