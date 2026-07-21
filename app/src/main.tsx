import { mountApplication } from "./bootstrap";
import { BROWSER_WORKSPACE_PORTS } from "./features/workspace/browser-workspace-ports";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("Missing #root element");
}

mountApplication(rootElement, BROWSER_WORKSPACE_PORTS);
