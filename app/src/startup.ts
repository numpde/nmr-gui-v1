import type { ResultViewerRoute } from "./features/result-viewer/result-viewer-route";

/** Minimum loading-screen duration; dependency loading runs concurrently. */
export const MINIMUM_LOADING_DURATION_MS = 2_000;

type ApplicationRoute =
  | "deprecated-workspace"
  | "v1b-workspace"
  | "v1b-result-viewer-candidate"
  | "not-found";

export async function startApplication(rootElement: HTMLElement): Promise<void> {
  const loadingStartedAt = performance.now();
  let invitationCaptured = false;
  try {
    let invitationToken = captureCredentialInvitationToken();
    invitationCaptured = invitationToken !== undefined;
    const route = resolveAndCanonicalizeApplicationRoute();
    // The invitation controller is pure. Load it with theme while keeping
    // browser composition behind successful theme initialization.
    const [{ initTheme }, invitation] = await Promise.all([
      import("./ui/theme"),
      invitationToken === undefined || route === "deprecated-workspace"
        ? undefined
        : import("./features/workspace/credential-invitation")
            .then(({ createCredentialInvitation }) => createCredentialInvitation(invitationToken!))
    ]);
    initTheme();
    if (route === "deprecated-workspace") {
      renderDeprecatedWorkspace(rootElement, invitationToken);
      return;
    }
    invitationToken = undefined;
    switch (route) {
      case "v1b-result-viewer-candidate": {
        const { parseResultViewerRoute } = await import(
          "./features/result-viewer/result-viewer-route"
        );
        const viewerRoute = parseResultViewerRoute(window.location);
        if (viewerRoute === undefined) {
          renderNotFound(rootElement);
          return;
        }
        await mountViewer(rootElement, viewerRoute, loadingStartedAt);
        return;
      }
      case "not-found":
        renderNotFound(rootElement);
        return;
      case "v1b-workspace": {
        const [{ BROWSER_WORKSPACE_PORTS }, { mountColumnWorkspace }, runtimeConfig] = await Promise.all([
          import("./features/workspace/browser-workspace-ports"),
          import("./column-bootstrap"),
          import("./config/runtime-config").then(({ readRuntimeConfig }) => readRuntimeConfig())
        ]);
        await waitForMinimumLoadingDuration(loadingStartedAt);
        mountColumnWorkspace(rootElement, BROWSER_WORKSPACE_PORTS, runtimeConfig, ...(invitation ? [invitation] as const : []));
        return;
      }
    }
  } catch (error) {
    const diagnostic = error instanceof Error ? error.message : undefined;
    console.error(
      "Workspace application could not start:",
      diagnostic ?? "startup threw a non-Error value"
    );
    renderStartupFailure(rootElement, diagnostic, invitationCaptured);
  }
}

export function captureCredentialInvitationToken(): string | undefined {
  if (!window.location.hash.startsWith("#invite=")) return undefined;
  const token = new URLSearchParams(window.location.hash.slice(1)).get("invite") ?? "";
  window.history.replaceState(window.history.state, "",
    `${window.location.pathname}${window.location.search}`
  );
  return token;
}

function resolveAndCanonicalizeApplicationRoute(): ApplicationRoute {
  const { pathname } = window.location;
  if (pathname === "/") {
    replacePathnamePreservingSearchAndHash("/v1b");
    return "v1b-workspace";
  }
  if (pathname === "/v1a/") {
    replacePathnamePreservingSearchAndHash("/v1a");
    return "deprecated-workspace";
  }
  if (pathname === "/v1a") return "deprecated-workspace";
  if (pathname === "/v1b/") {
    replacePathnamePreservingSearchAndHash("/v1b");
    return "v1b-workspace";
  }
  if (pathname === "/v1b") return "v1b-workspace";
  if (pathname.startsWith("/v1b/")) {
    return "v1b-result-viewer-candidate";
  }
  return "not-found";
}

function replacePathnamePreservingSearchAndHash(
  pathname: "/v1a" | "/v1b"
): void {
  const { search, hash } = window.location;
  window.history.replaceState(
    window.history.state,
    "",
    `${pathname}${search}${hash}`
  );
}

async function mountViewer(
  rootElement: HTMLElement,
  route: ResultViewerRoute,
  loadingStartedAt: number
): Promise<void> {
  const [{ BROWSER_RESULT_VIEWER_PORTS }, { mountResultViewer }, runtimeConfig] = await Promise.all([
    import("./features/result-viewer/browser-result-viewer-ports"),
    import("./result-viewer-bootstrap"),
    import("./config/runtime-config").then(({ readRuntimeConfig }) => readRuntimeConfig())
  ]);
  await waitForMinimumLoadingDuration(loadingStartedAt);
  mountResultViewer(rootElement, BROWSER_RESULT_VIEWER_PORTS, route, runtimeConfig);
}

async function waitForMinimumLoadingDuration(startedAt: number): Promise<void> {
  const remaining = MINIMUM_LOADING_DURATION_MS - (performance.now() - startedAt);
  if (remaining > 0) await new Promise<void>(resolve => window.setTimeout(resolve, remaining));
}

/** Keeps old bookmarks useful without loading the retired workspace. */
function renderDeprecatedWorkspace(rootElement: HTMLElement, invitationToken: string | undefined): void {
  const label = "Workspace v1a is deprecated";
  document.title = label;
  const heading = document.createElement("h1");
  heading.id = "app-title";
  heading.textContent = label;
  const workspaceLink = document.createElement("a");
  workspaceLink.href = `/${window.location.search}${invitationToken === undefined
    ? "" : `#invite=${encodeURIComponent(invitationToken)}`}`;
  workspaceLink.textContent = "Open the current workspace";
  const main = document.createElement("main");
  main.className = "startup-status";
  main.setAttribute("aria-labelledby", heading.id);
  main.append(heading, workspaceLink);
  rootElement.replaceChildren(main);
}

function renderNotFound(rootElement: HTMLElement): void {
  document.title = "Page not found";

  const heading = document.createElement("h1");
  heading.id = "app-title";
  heading.textContent = "Page not found";

  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = "This page does not exist.";

  const workspaceLink = document.createElement("a");
  workspaceLink.href = "/";
  /** @messageContext Entry-module navigation from an unknown application route. */
  workspaceLink.textContent = "Open the workspace";

  const main = document.createElement("main");
  main.className = "app-shell";
  main.setAttribute("aria-labelledby", heading.id);
  main.append(heading, message, workspaceLink);

  rootElement.replaceChildren(main);
}

function renderStartupFailure(
  rootElement: HTMLElement,
  diagnostic: string | undefined,
  invitationCaptured: boolean
): void {
  /** @messageContext Application entry startup failed after the import-free guard handed off. */
  const failureLabel = "Workspace unavailable";
  document.title = failureLabel;

  const heading = document.createElement("h1");
  heading.id = "app-title";
  heading.textContent = failureLabel;

  const contractMismatch = diagnostic?.startsWith("API contract ") ?? false;
  const applicationFileFailure = diagnostic !== undefined && (
    diagnostic.startsWith("Failed to fetch dynamically imported module:") ||
    diagnostic.startsWith("error loading dynamically imported module:") ||
    diagnostic === "Importing a module script failed."
  );
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = contractMismatch
    ? "The installed application files do not agree about the API contract, so the workspace was not opened."
    : applicationFileFailure
      ? "The browser could not load an application file, so the workspace was not opened."
      : "The application could not complete startup, so the workspace was not opened.";

  const recovery = document.createElement("p");
  /**
   * @displayWhen Startup reports a contract mismatch, application-file loading failure, or another bootstrap failure.
   * @evidence The caught diagnostic selects recovery advice; a failed dynamic import cannot identify every network or deployment cause.
   */
  recovery.textContent = contractMismatch
    ? "Reload the page to fetch a complete copy of the current application. If the problem continues, contact the application operator and ask them to rebuild and redeploy the application from one revision."
    : applicationFileFailure
      ? "Check your internet connection, then reload the page to try again. A connection change or an application update can interrupt loading. If the problem continues, contact the application operator and report an application-file loading failure."
      : "Reload the page to fetch the current application. If the problem continues, contact the application operator and report a startup failure.";

  const reload = document.createElement("button");
  reload.type = "button";
  /** @messageContext Entry-module startup recovery; this renderer must not acquire runtime imports. */
  reload.textContent = "Reload page";
  reload.addEventListener("click", () => window.location.reload());

  const main = document.createElement("main");
  main.className = "app-shell";
  main.setAttribute("aria-labelledby", heading.id);
  main.append(heading, message, recovery, reload);
  if (invitationCaptured) {
    const invitationRecovery = document.createElement("p");
    invitationRecovery.textContent = "To continue activation after reloading, reopen your original invitation link. Reloading this page alone will not restore the invitation.";
    main.append(invitationRecovery);
  }

  rootElement.replaceChildren(main);
}
