// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../../../src/App";
import { testWorkspacePorts } from "../helpers/workspace-ports";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("App skeleton", () => {
  it("renders the Molecular debugger without API access", () => {
    render(
      <App
        runtimeConfig={{
          nmrApiOrigin: "http://127.0.0.1:8000",
          sourceCommit: "0123456789abcdef0123456789abcdef01234567"
        }}
        workspacePorts={testWorkspacePorts()}
      />
    );

    expect(screen.getByRole("heading", { name: "Molecular debugger" })).toBeTruthy();
    const credential = screen.getByRole("region", { name: "Signing" });
    const authentication = screen.getByRole("region", {
      name: "API authentication"
    });
    expect(screen.getByRole("heading", { name: "Signing", level: 3 })).toBeTruthy();
    expect(screen.getByRole("heading", {
      name: "API authentication",
      level: 3
    })).toBeTruthy();
    expect(credential.parentElement).toBe(authentication.parentElement);
    expect(credential.parentElement?.className).toBe("workspace-sections");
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

  it("keeps build identity visible when the workspace fails to render", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const workspacePorts = new Proxy(testWorkspacePorts(), {
      get(target, property, receiver) {
        if (property === "rememberedSigningCredentialStore") {
          throw new Error("Workspace render failed");
        }
        return Reflect.get(target, property, receiver);
      }
    });

    render(
      <App
        runtimeConfig={{
          nmrApiOrigin: "http://127.0.0.1:8000",
          sourceCommit: "0123456789abcdef0123456789abcdef01234567"
        }}
        workspacePorts={workspacePorts}
      />
    );

    expect(screen.getByRole("heading", { name: "Molecular debugger" })).toBeTruthy();
    expect(screen.getByText("Molecular debugger stopped rendering.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "If a mutation was in flight, its outcome may be unconfirmed."
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Inspect current API state before repeating it."
    );
    expect(screen.queryByText("Workspace render failed")).toBeNull();
    expect(screen.getByRole("button", { name: "Restart workspace" })).toBeTruthy();
    expect(
      screen.getByRole("contentinfo", { name: "Build information" }).textContent
    ).toBe("Commit 0123456789abcdef0123456789abcdef01234567");
  });
});
