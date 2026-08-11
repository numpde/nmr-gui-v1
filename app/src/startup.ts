export async function startApplication(rootElement: HTMLElement): Promise<void> {
  try {
    const { BROWSER_WORKSPACE_PORTS } = await import(
      "./features/workspace/browser-workspace-ports"
    );
    const { mountApplication } = await import("./bootstrap");
    mountApplication(rootElement, BROWSER_WORKSPACE_PORTS);
  } catch (error) {
    console.error(
      "NMR GUI application could not start:",
      error instanceof Error
        ? error.message
        : "startup threw a non-Error value"
    );
    renderStartupFailure(rootElement);
  }
}

function renderStartupFailure(rootElement: HTMLElement): void {
  document.title = "Molecular debugger unavailable";

  const heading = document.createElement("h1");
  heading.id = "app-title";
  heading.textContent = "Molecular debugger unavailable";

  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent =
    "The application could not start. Reload the page. If the problem continues, contact the application operator.";

  const main = document.createElement("main");
  main.className = "app-shell";
  main.setAttribute("aria-labelledby", heading.id);
  main.append(heading, message);

  rootElement.replaceChildren(main);
}
