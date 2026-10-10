// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../../../src/App";
import { testWorkspacePorts } from "../helpers/workspace-ports";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("App skeleton", () => {
  it("does not claim a commit for an unadmitted build", () => {
    render(
      <App
        runtimeConfig={{
          nmrApiOrigin: "http://127.0.0.1:8000",
          sourceCommit: null
        }}
        workspacePorts={testWorkspacePorts()}
      />
    );

    expect(
      screen.getByText("Development build")
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "About", exact: true }));
    expect(screen.getByRole("link", { name: "About the NMR API (opens in a new tab)" }).getAttribute("href"))
      .toBe("http://127.0.0.1:8000/api/about/");
  });

});
