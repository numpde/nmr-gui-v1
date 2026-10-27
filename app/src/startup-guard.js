// This guard must run without imports: even the entry module's dependencies can fail.
window.addEventListener("error", function (event) {
  const script = event.target;
  if (!(script instanceof HTMLScriptElement) || !script.src) return;
  function showFailure() {
    const root = document.getElementById("root");
    if (!root?.querySelector(".startup-status [role=status]")) return;

    /** @messageContext Import-free guard shown when startup scripts cannot load. */
    const failureLabel = "Workspace unavailable";
    document.title = failureLabel;
    const main = document.createElement("main");
    main.className = "startup-status";
    const heading = document.createElement("h1");
    heading.textContent = failureLabel;
    const message = document.createElement("p");
    message.setAttribute("role", "alert");
    message.textContent = "The browser could not load a startup script or one of its dependencies, so the workspace could not start.";
    const evidence = document.createElement("p");
    const failed = performance.getEntriesByType("resource").filter(function (entry) {
      return entry.initiatorType === "script" && entry.responseStatus >= 400;
    });
    evidence.textContent = failed.length
      ? failed.map(function (entry) {
          return "HTTP " + entry.responseStatus + ": " + new URL(entry.name).pathname.slice(0, 500);
        }).join("; ")
      : "Startup script: " + new URL(script.src).pathname.slice(0, 500) + ". The browser did not provide the failed dependency or HTTP status.";
    const recovery = document.createElement("p");
    /**
     * @displayWhen The import-free guard observes a startup script load failure.
     * @evidence Browser script errors and resource timing provide limited diagnostics; the application bundle has not started.
     */
    recovery.textContent = "Reload the page to try again. If loading still fails, report this message to the application operator. The browser console may show more details about the blocked request.";
    const reload = document.createElement("button");
    reload.type = "button";
    /** @messageContext Import-free script-load recovery; no application modules are available. */
    reload.textContent = "Reload page";
    reload.addEventListener("click", function () { window.location.reload(); });
    main.append(heading, message, evidence, recovery, reload);
    root.replaceChildren(main);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showFailure, { once: true });
  } else {
    showFailure();
  }
}, true);
