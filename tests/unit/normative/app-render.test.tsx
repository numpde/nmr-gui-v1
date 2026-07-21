// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { App } from "../../../src/App";
import { testWorkspacePorts } from "../helpers/workspace-ports";

afterEach(cleanup);

describe("App skeleton", () => {
  it("renders the NMR workspace without API access", () => {
    render(
      <App
        runtimeConfig={{
          nmrApiOrigin: "http://127.0.0.1:8000",
          sourceCommit: "0123456789abcdef0123456789abcdef01234567"
        }}
        workspacePorts={testWorkspacePorts()}
      />
    );

    expect(screen.getByRole("heading", { name: "NMR workspace" })).toBeTruthy();
    expect(screen.getByRole("form", { name: "Credential" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Credential JSON" })).toBeTruthy();
    expect(
      screen.getByRole("contentinfo", { name: "Build information" }).textContent
    ).toBe("Commit 0123456789abcdef0123456789abcdef01234567");
  });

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
      screen.getByRole("contentinfo", { name: "Build information" }).textContent
    ).toBe("Development build");
  });
});
