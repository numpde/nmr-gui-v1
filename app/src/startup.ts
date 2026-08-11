export async function startApplication(rootElement: HTMLElement): Promise<void> {
  try {
    const { BROWSER_WORKSPACE_PORTS } = await import(
      "./features/workspace/browser-workspace-ports"
    );
    const { mountApplication } = await import("./bootstrap");
    mountApplication(rootElement, BROWSER_WORKSPACE_PORTS);
  } catch (error) {
    const diagnostic = error instanceof Error ? error.message : undefined;
    console.error(
      "NMR GUI application could not start:",
      diagnostic ?? "startup threw a non-Error value"
    );
    renderStartupFailure(rootElement, diagnostic);
  }
}

function renderStartupFailure(
  rootElement: HTMLElement,
  diagnostic: string | undefined
): void {
  document.title = "Molecular debugger unavailable";

  const heading = document.createElement("h1");
  heading.id = "app-title";
  heading.textContent = "Molecular debugger unavailable";

  const contractMismatch = diagnostic?.startsWith("API contract ") ?? false;
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = contractMismatch
    ? "The installed application files do not agree about the API contract, so the workspace was not opened."
    : "The application could not complete startup, so the workspace was not opened.";

  const recovery = document.createElement("p");
  recovery.textContent = contractMismatch
    ? "Reload the page to fetch a complete copy of the current application. If the problem continues, contact the application operator and ask them to rebuild and redeploy the GUI from one revision."
    : "Reload the page to fetch the current application. If the problem continues, contact the application operator and report a startup failure.";

  const main = document.createElement("main");
  main.className = "app-shell";
  main.setAttribute("aria-labelledby", heading.id);
  main.append(heading, message, recovery);

  rootElement.replaceChildren(main);
}
