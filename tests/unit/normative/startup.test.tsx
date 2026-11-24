// @vitest-environment jsdom
import { within } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const columnBootstrapPath = "../../../src/column-bootstrap";
const resultViewerBootstrapPath = "../../../src/result-viewer-bootstrap";
const resultViewerRoutePath =
  "../../../src/features/result-viewer/result-viewer-route";
const browserCompositionPath =
  "../../../src/features/workspace/browser-workspace-ports";
const viewerCompositionPath =
  "../../../src/features/result-viewer/browser-result-viewer-ports";
const contractDiagnostic =
  "API contract job-execution-attempt-list operation and schemas must keep the reviewed shapes.";

describe("application startup", () => {
  const runtimeConfig = { nmrApiOrigin: "https://api.example.test", sourceCommit: null };
  beforeEach(() => { window.__NMR_GUI_RUNTIME_CONFIG__ = runtimeConfig; });

  it.each([
    ["/v1b", columnBootstrapPath, browserCompositionPath, "BROWSER_WORKSPACE_PORTS", "mountColumnWorkspace"],
    ["/v1b/result-candidate", resultViewerBootstrapPath, viewerCompositionPath, "BROWSER_RESULT_VIEWER_PORTS", "mountResultViewer"]
  ])("keeps a ready %s loading screen until the configured minimum", async (path, bootstrap, portsPath, portsName, mountName) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    window.history.replaceState(null, "", path);
    const mount = vi.fn();
    vi.doMock("../../../src/ui/theme", () => ({ initTheme: vi.fn() }));
    vi.doMock(portsPath, () => ({ [portsName]: {} }));
    vi.doMock(bootstrap, () => ({ [mountName]: mount }));
    vi.doMock(resultViewerRoutePath, () => ({ parseResultViewerRoute: () => ({ jobRef: "job:one" }) }));
    const { startApplication, MINIMUM_LOADING_DURATION_MS } = await import("../../../src/startup");
    const starting = startApplication(appendRoot());
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(MINIMUM_LOADING_DURATION_MS - 1);
    expect(mount).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await starting;
    expect(mount).toHaveBeenCalledOnce();
  });

  it.each([
    ["/v1b", columnBootstrapPath, browserCompositionPath, "BROWSER_WORKSPACE_PORTS", "mountColumnWorkspace"],
    ["/v1b/result-candidate", resultViewerBootstrapPath, viewerCompositionPath, "BROWSER_RESULT_VIEWER_PORTS", "mountResultViewer"]
  ])("adds no extra delay after slow %s dependency loading", async (path, bootstrap, portsPath, portsName, mountName) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    window.history.replaceState(null, "", path);
    let didLoad!: () => void;
    let releasePorts!: () => void;
    const loaded = new Promise<void>(resolve => { didLoad = resolve; });
    const release = new Promise<void>(resolve => { releasePorts = resolve; });
    const mount = vi.fn();
    vi.doMock("../../../src/ui/theme", () => ({ initTheme: vi.fn() }));
    vi.doMock(portsPath, async () => { didLoad(); await release; return { [portsName]: {} }; });
    vi.doMock(bootstrap, () => ({ [mountName]: mount }));
    vi.doMock(resultViewerRoutePath, () => ({ parseResultViewerRoute: () => ({ jobRef: "job:one" }) }));
    const { startApplication, MINIMUM_LOADING_DURATION_MS } = await import("../../../src/startup");
    const starting = startApplication(appendRoot());
    await loaded;
    await vi.advanceTimersByTimeAsync(MINIMUM_LOADING_DURATION_MS + 500);
    expect(mount).not.toHaveBeenCalled();
    releasePorts();
    await starting;
    expect(mount).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["/v1b", "/v1b/result-candidate"])("reports invalid configuration at %s without waiting", async path => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    window.history.replaceState(null, "", path);
    window.__NMR_GUI_RUNTIME_CONFIG__ = { nmrApiOrigin: "invalid", sourceCommit: null };
    const mount = vi.fn();
    vi.doMock("../../../src/ui/theme", () => ({ initTheme: vi.fn() }));
    vi.doMock(browserCompositionPath, () => ({ BROWSER_WORKSPACE_PORTS: {} }));
    vi.doMock(viewerCompositionPath, () => ({ BROWSER_RESULT_VIEWER_PORTS: {} }));
    vi.doMock(columnBootstrapPath, () => ({ mountColumnWorkspace: mount }));
    vi.doMock(resultViewerBootstrapPath, () => ({ mountResultViewer: mount }));
    vi.doMock(resultViewerRoutePath, () => ({ parseResultViewerRoute: () => ({ jobRef: "job:one" }) }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const root = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    await startApplication(root);
    expect(within(root).getByRole("heading", { name: "Workspace unavailable" })).toBeTruthy();
    expect(mount).not.toHaveBeenCalled();
    expect(performance.now()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("strips an invitation before asynchronous startup and passes only its clearable controller to the workspace", async () => {
    window.history.replaceState(null, "", "/#invite=synthetic-startup-invitation");
    const mountColumnWorkspace = vi.fn();
    vi.doMock("../../../src/ui/theme", () => {
      expect(window.location.hash).toBe("");
      return { initTheme: vi.fn() };
    });
    vi.doMock(browserCompositionPath, () => ({ BROWSER_WORKSPACE_PORTS: {} }));
    vi.doMock(columnBootstrapPath, () => ({ mountColumnWorkspace }));
    const { startApplication } = await import("../../../src/startup");
    await startApplication(appendRoot());
    expect(window.location.pathname).toBe("/v1b");
    expect(mountColumnWorkspace).toHaveBeenCalledOnce();
    const invitation = mountColumnWorkspace.mock.calls[0]?.[3];
    expect(invitation.read()).toEqual({ status: "pending" });
    invitation.dismiss();
    expect(invitation.read()).toEqual({ status: "closed" });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete window.__NMR_GUI_RUNTIME_CONFIG__;
    document.body.replaceChildren();
    document.title = "";
    window.history.replaceState(null, "", "/");
    vi.doUnmock(columnBootstrapPath);
    vi.doUnmock(resultViewerBootstrapPath);
    vi.doUnmock(resultViewerRoutePath);
    vi.doUnmock(browserCompositionPath);
    vi.doUnmock(viewerCompositionPath);
    vi.doUnmock("../../../src/ui/theme");
    vi.doUnmock("../../../src/features/workspace/credential-invitation");
    vi.resetModules();
  });

  it("loads an invitation alongside pending theme without opening the workspace", async () => {
    window.history.replaceState(null, "", "/v1b#invite=synthetic-startup-invitation");
    let releaseTheme!: (module: { initTheme: () => void }) => void;
    const theme = new Promise<{ initTheme: () => void }>(resolve => { releaseTheme = resolve; });
    const initTheme = vi.fn();
    const invitation = Object.freeze({ fixture: "invitation" });
    const createInvitation = vi.fn(() => invitation);
    const composeWorkspace = vi.fn();
    const mount = vi.fn();
    vi.doMock("../../../src/ui/theme", () => theme);
    vi.doMock("../../../src/features/workspace/credential-invitation", () => ({ createCredentialInvitation: createInvitation }));
    vi.doMock(browserCompositionPath, () => { composeWorkspace(); return { BROWSER_WORKSPACE_PORTS: {} }; });
    vi.doMock(columnBootstrapPath, () => ({ mountColumnWorkspace: mount }));
    const root = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    const starting = startApplication(root);
    try {
      await vi.waitFor(() => expect(createInvitation).toHaveBeenCalledWith("synthetic-startup-invitation"));
      expect(window.location.hash).toBe("");
      expect(initTheme).not.toHaveBeenCalled();
      expect(composeWorkspace).not.toHaveBeenCalled();
      expect(mount).not.toHaveBeenCalled();
    } finally {
      releaseTheme({ initTheme });
      await starting;
    }
    expect(initTheme).toHaveBeenCalledOnce();
    expect(mount.mock.calls[0]?.[3]).toBe(invitation);
  });

  it("contains a shared startup dependency failure before opening the workspace", async () => {
    const composeWorkspace = vi.fn();
    vi.doMock(browserCompositionPath, () => {
      composeWorkspace();
      return { BROWSER_WORKSPACE_PORTS: {} };
    });
    vi.doMock("../../../src/ui/theme", () => {
      throw new Error("Shared theme dependency could not load.");
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    await startApplication(rootElement);
    expectSafeStartupFailure(rootElement, consoleError, "generic");
    expect(composeWorkspace).not.toHaveBeenCalled();
  });

  it("contains a browser-composition load failure without mounting the workspace", async () => {
    const mountColumnWorkspace = vi.fn();
    vi.doMock(browserCompositionPath, () => {
      throw new Error(
        "API contract job-execution-attempt-list operation and schemas must keep the reviewed shapes."
      );
    });
    vi.doMock(columnBootstrapPath, () => {
      return { mountColumnWorkspace };
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expectSafeStartupFailure(rootElement, consoleError, "generic");
    expect(mountColumnWorkspace).not.toHaveBeenCalled();
  });

  it.each([
    ["/v1b", columnBootstrapPath, "mountColumnWorkspace"],
    ["/v1b/result-candidate", resultViewerBootstrapPath, "mountResultViewer"]
  ])("loads %s independently of pending browser ports, but waits to mount", async (path, bootstrap, mountName) => {
    window.history.replaceState(null, "", path);
    let releasePorts!: () => void;
    const pendingPorts = new Promise<void>(resolve => { releasePorts = resolve; });
    const browserWorkspacePorts = Object.freeze({ fixture: "browser ports" });
    const bootstrapStarted = vi.fn();
    const mount = vi.fn();
    vi.doMock(browserCompositionPath, async () => {
      await pendingPorts;
      return { BROWSER_WORKSPACE_PORTS: browserWorkspacePorts };
    });
    vi.doMock(viewerCompositionPath, async () => {
      await pendingPorts;
      return { BROWSER_RESULT_VIEWER_PORTS: browserWorkspacePorts };
    });
    vi.doMock(bootstrap, () => { bootstrapStarted(); return { [mountName]: mount }; });
    vi.doMock(resultViewerRoutePath, () => ({ parseResultViewerRoute: () => ({ jobRef: "job:one" }) }));
    const root = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    const starting = startApplication(root);
    try {
      await vi.waitFor(() => expect(bootstrapStarted).toHaveBeenCalledOnce());
      expect(mount).not.toHaveBeenCalled();
    } finally {
      releasePorts();
      await starting;
    }
    expect(mount).toHaveBeenCalledOnce();
    expect(mount.mock.calls[0]?.slice(0, 2)).toEqual([root, browserWorkspacePorts]);
  });

  it("carries an invitation from the retired route into the current workspace link", async () => {
    window.history.replaceState(null, "", "/v1a?view=wide#invite=synthetic-retired-invitation");
    vi.doMock(browserCompositionPath, () => { throw new Error("The retired route must not load signing ports."); });
    vi.doMock("../../../src/features/workspace/credential-invitation", () => { throw new Error("The retired route must not load an invitation controller."); });
    const root = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    await startApplication(root);
    expect(window.location.hash).toBe("");
    expect(within(root).getByRole("link").getAttribute("href"))
      .toBe("/?view=wide#invite=synthetic-retired-invitation");
    expect(root.textContent).not.toContain("synthetic-retired-invitation");
  });

  it.each([
    ["/v1b", columnBootstrapPath],
    ["/v1b/result-candidate", resultViewerBootstrapPath]
  ])("contains a failed %s bootstrap even when browser ports finish later", async (path, bootstrap) => {
    window.history.replaceState(null, "", path);
    let releasePorts!: () => void;
    const pendingPorts = new Promise<void>(resolve => { releasePorts = resolve; });
    vi.doMock(browserCompositionPath, async () => {
      await pendingPorts;
      return { BROWSER_WORKSPACE_PORTS: {} };
    });
    vi.doMock(bootstrap, () => { throw new Error("Application chunk could not load."); });
    vi.doMock(resultViewerRoutePath, () => ({ parseResultViewerRoute: () => ({ jobRef: "job:one" }) }));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const root = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    const starting = startApplication(root);
    try {
      await vi.waitFor(() => expect(within(root).getByRole("heading", { name: "Workspace unavailable" })).toBeTruthy());
    } finally {
      releasePorts();
      await starting;
    }
    expectSafeStartupFailure(root, consoleError, "generic");
  });

  it.each(["/v1a", "/v1a/"])("shows only a deprecation notice at %s without loading the workspace", async (path) => {
    window.history.replaceState(null, "", path);
    const loadPorts = vi.fn(() => { throw new Error("Deprecated routes must not load browser ports."); });
    vi.doMock(browserCompositionPath, loadPorts);
    const root = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    await startApplication(root);
    expect(within(root).getByRole("heading").textContent).toMatch(/deprecated/i);
    expect(within(root).getByRole("link").getAttribute("href")).toBe("/");
    expect(loadPorts).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/v1a");
  });

  it("forwards the root route to v1b", async () => {
    window.history.replaceState(null, "", "/?view=wide#results");
    const browserWorkspacePorts = Object.freeze({ fixture: "browser ports" });
    const mountColumnWorkspace = vi.fn();
    vi.doMock(browserCompositionPath, () => ({
      BROWSER_WORKSPACE_PORTS: browserWorkspacePorts
    }));
    vi.doMock(columnBootstrapPath, () => ({ mountColumnWorkspace }));
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expect(window.location.pathname).toBe("/v1b");
    expect(window.location.search).toBe("?view=wide");
    expect(window.location.hash).toBe("#results");
    expect(mountColumnWorkspace).toHaveBeenCalledWith(
      rootElement,
      browserWorkspacePorts,
      runtimeConfig
    );
  });

  it("canonicalizes /v1b/ and isolates the v1b workspace bootstrap", async () => {
    window.history.replaceState(null, "", "/v1b/");
    const mountColumnWorkspace = vi.fn();
    const browserWorkspacePorts = Object.freeze({ fixture: "browser ports" });
    vi.doMock(browserCompositionPath, () => ({
      BROWSER_WORKSPACE_PORTS: browserWorkspacePorts
    }));
    vi.doMock(columnBootstrapPath, () => ({ mountColumnWorkspace }));
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expect(mountColumnWorkspace).toHaveBeenCalledOnce();
    expect(mountColumnWorkspace).toHaveBeenCalledWith(
      rootElement,
      browserWorkspacePorts,
      runtimeConfig
    );
    expect(window.location.pathname).toBe("/v1b");
  });

  it("passes an admitted result route to the isolated viewer bootstrap", async () => {
    const resultRef = `analysis_result:sha256:${"a".repeat(64)}`;
    window.history.replaceState(null, "", "/v1b/future/viewer-shape");
    const viewerRoute = {
      jobRef: "job:one",
      analysisResultRef: resultRef,
      credentialRef: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266"
    };
    const mountResultViewer = vi.fn();
    const browserWorkspacePorts = Object.freeze({ fixture: "browser ports" });
    vi.doMock(viewerCompositionPath, () => ({
      BROWSER_RESULT_VIEWER_PORTS: browserWorkspacePorts
    }));
    vi.doMock(resultViewerRoutePath, () => ({
      parseResultViewerRoute: vi.fn(() => viewerRoute)
    }));
    vi.doMock(resultViewerBootstrapPath, () => ({ mountResultViewer }));
    vi.doMock(columnBootstrapPath, () => ({ mountColumnWorkspace: vi.fn() }));
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expect(mountResultViewer).toHaveBeenCalledWith(
      rootElement,
      browserWorkspacePorts,
      viewerRoute,
      runtimeConfig
    );
  });

  it("rejects a nested v1b path not admitted by the result route", async () => {
    window.history.replaceState(null, "", "/v1b/not-a-result");
    const mountResultViewer = vi.fn();
    vi.doMock(resultViewerBootstrapPath, () => ({ mountResultViewer }));
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expect(within(rootElement).getByRole("heading", {
      name: "Page not found"
    })).toBeTruthy();
    expect(mountResultViewer).not.toHaveBeenCalled();
  });

  it("contains a viewer-route contract failure", async () => {
    window.history.replaceState(
      null,
      "",
      `/v1b/jobs/job:one/analysis-results/analysis_result:sha256:${"a".repeat(64)}` +
        "#credential=credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266"
    );
    vi.doMock(resultViewerRoutePath, () => {
      throw new Error(contractDiagnostic);
    });
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expectSafeStartupFailure(rootElement, consoleError, "generic");
  });

  it.each([
    "Failed to fetch dynamically imported module: https://example.test/private-module.js",
    "error loading dynamically imported module: https://example.test/private-module.js",
    "Importing a module script failed."
  ])("offers connection guidance and reload for a module loading failure: %s", async (diagnostic) => {
    vi.doMock("../../../src/ui/theme", () => ({
      initTheme: () => { throw new TypeError(diagnostic); }
    }));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    await startApplication(rootElement);

    expect(within(rootElement).getByRole("alert").textContent)
      .toContain("could not load an application file");
    expect(rootElement.textContent).toContain("Check your internet connection");
    expect(rootElement.textContent).toContain("can interrupt loading");
    expect(rootElement.textContent).not.toContain(diagnostic);
    expect(rootElement.textContent).not.toContain("private-module.js");
    expect(within(rootElement).getByRole("button", { name: "Reload page" })).toBeTruthy();
    expect(consoleError).toHaveBeenCalledWith("Workspace application could not start:", diagnostic);
  });

  it("explains how to resume an invitation after startup fails without exposing its token", async () => {
    window.history.replaceState(null, "", "/#invite=synthetic-startup-invitation");
    vi.doMock("../../../src/ui/theme", () => ({
      initTheme: () => { throw new TypeError("Failed to fetch dynamically imported module: https://example.test/theme.js"); }
    }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");
    await startApplication(rootElement);

    expect(window.location.hash).toBe("");
    expect(rootElement.textContent).toContain("reopen your original invitation link");
    expect(rootElement.textContent).toContain("Reloading this page alone will not restore the invitation");
    expect(rootElement.textContent).not.toContain("synthetic-startup-invitation");
  });

  it("explains an API-contract rejection without exposing its diagnostic", async () => {
    window.history.replaceState(null, "", "/v1b");
    vi.doMock(browserCompositionPath, () => ({
      BROWSER_WORKSPACE_PORTS: Object.freeze({ fixture: "browser ports" })
    }));
    vi.doMock(columnBootstrapPath, () => ({
      mountColumnWorkspace: () => {
        throw new Error(contractDiagnostic);
      }
    }));
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const rootElement = appendRoot();
    const { startApplication } = await import("../../../src/startup");

    await startApplication(rootElement);

    expectSafeStartupFailure(
      rootElement,
      consoleError,
      "contract",
      contractDiagnostic
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Workspace application could not start:",
      contractDiagnostic
    );
  });
});

function expectSafeStartupFailure(
  rootElement: HTMLElement,
  consoleError: ReturnType<typeof vi.spyOn>,
  kind: "contract" | "generic",
  diagnostic?: string
): void {
  expect(within(rootElement).getByRole("heading", {
    name: "Workspace unavailable"
  })).toBeTruthy();
  const renderedFailure = rootElement.textContent ?? "";
  expect(within(rootElement).getByRole("alert").textContent).toContain(
    "workspace was not opened"
  );
  expect(renderedFailure).toContain("Reload the page");
  expect(renderedFailure).toContain("contact the application operator");
  if (diagnostic !== undefined) {
    expect(renderedFailure).not.toContain(diagnostic);
  }
  if (kind === "contract") {
    expect(renderedFailure).toContain(
      "installed application files do not agree about the API contract"
    );
    expect(renderedFailure).toContain(
      "rebuild and redeploy the application from one revision"
    );
  } else {
    expect(renderedFailure).toContain("could not complete startup");
    expect(renderedFailure).not.toContain("API contract");
  }
  expect(document.title).toBe("Workspace unavailable");
  expect(within(rootElement).getByRole("button", { name: "Reload page" })).toBeTruthy();
  expect(consoleError).toHaveBeenCalledOnce();
  expect(consoleError).toHaveBeenCalledWith(
    "Workspace application could not start:",
    expect.any(String)
  );
}

function appendRoot(): HTMLElement {
  const rootElement = document.createElement("div");
  rootElement.id = "root";
  document.body.append(rootElement);
  return rootElement;
}
