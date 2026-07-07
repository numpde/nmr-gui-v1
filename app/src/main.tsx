import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { readRuntimeConfig } from "./config/runtime-config";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("Missing #root element");
}

createRoot(rootElement).render(
  <StrictMode>
    <App runtimeConfig={readRuntimeConfig()} />
  </StrictMode>
);
