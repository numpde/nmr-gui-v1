export async function startApplication(rootElement: HTMLElement): Promise<void> {
  const route = openApplicationRoute();
  if (route === "not-found") {
    renderNotFound(rootElement);
    return;
  }

  try {
    if (route === "columns") {
      const { BROWSER_WORKSPACE_PORTS } = await import(
        "./features/workspace/browser-workspace-ports"
      );
      const { mountColumnWorkspace } = await import("./column-bootstrap");
      mountColumnWorkspace(rootElement, BROWSER_WORKSPACE_PORTS);
      return;
    }
    const { BROWSER_WORKSPACE_PORTS } = await import(
      "./features/workspace/browser-workspace-ports"
    );
    const { mountApplication } = await import("./bootstrap");
    mountApplication(rootElement, BROWSER_WORKSPACE_PORTS);
  } catch (error) {
    const diagnostic = error instanceof Error ? error.message : undefined;
    console.error(
      "Workspace application could not start:",
      diagnostic ?? "startup threw a non-Error value"
    );
    renderStartupFailure(rootElement, diagnostic);
  }
}

function openApplicationRoute(): "panels" | "columns" | "not-found" {
  const { pathname, search, hash } = window.location;
  if (pathname === "/" || pathname === "/v1a/") {
    window.history.replaceState(
      window.history.state,
      "",
      `/v1a${search}${hash}`
    );
    return "panels";
  }
  if (pathname === "/v1a") return "panels";
  if (pathname === "/v1b/") {
    window.history.replaceState(
      window.history.state,
      "",
      `/v1b${search}${hash}`
    );
    return "columns";
  }
  return pathname === "/v1b" ? "columns" : "not-found";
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
  workspaceLink.href = "/v1a";
  workspaceLink.textContent = "Open the workspace";

  const main = document.createElement("main");
  main.className = "app-shell";
  main.setAttribute("aria-labelledby", heading.id);
  main.append(heading, message, workspaceLink);

  rootElement.replaceChildren(main);
}

function renderStartupFailure(
  rootElement: HTMLElement,
  diagnostic: string | undefined
): void {
  document.title = "Workspace unavailable";

  const heading = document.createElement("h1");
  heading.id = "app-title";
  heading.textContent = "Workspace unavailable";

  const contractMismatch = diagnostic?.startsWith("API contract ") ?? false;
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = contractMismatch
    ? "The installed application files do not agree about the API contract, so the workspace was not opened."
    : "The application could not complete startup, so the workspace was not opened.";

  const recovery = document.createElement("p");
  recovery.textContent = contractMismatch
    ? "Reload the page to fetch a complete copy of the current application. If the problem continues, contact the application operator and ask them to rebuild and redeploy the application from one revision."
    : "Reload the page to fetch the current application. If the problem continues, contact the application operator and report a startup failure.";

  const main = document.createElement("main");
  main.className = "app-shell";
  main.setAttribute("aria-labelledby", heading.id);
  main.append(heading, message, recovery);

  rootElement.replaceChildren(main);
}
