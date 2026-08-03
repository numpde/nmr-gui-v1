// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { developerDetailsPanelModel } from "../../../src/features/workspace/developer-details-panel-model";
import { DeveloperDetailsPanel } from "../../../src/features/workspace/DeveloperDetailsPanel";

describe("DeveloperDetailsPanel", () => {
  it("renders detached history presentation", () => {
    render(<DeveloperDetailsPanel model={developerDetailsPanelModel({ history: [] })} />);
    expect(screen.getByText("Developer details")).toBeTruthy();
    expect(screen.getByText("No signed request attempts are retained.")).toBeTruthy();
    expect(screen.getByLabelText("Request and response details")).toHaveProperty(
      "value",
      "No signed request details are retained in this tab."
    );
  });
});
