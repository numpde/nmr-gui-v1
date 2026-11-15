// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ColumnWorkspaceApplication } from "../../../src/column-bootstrap";
import { testWorkspacePorts } from "../helpers/workspace-ports";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("current workspace application", () => {
  it("uses the admitted API origin for agent discovery", async () => {
    render(
      <ColumnWorkspaceApplication
        runtimeConfig={{
          nmrApiOrigin: "http://127.0.0.1:8000"
        }}
        workspacePorts={testWorkspacePorts()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "About" }));
    expect((await screen.findByRole("link", { name: "For agents: the auto-discoverable API (opens in a new tab)" })).getAttribute("href"))
      .toBe("http://127.0.0.1:8000/.well-known/api-catalog");
  });

});
