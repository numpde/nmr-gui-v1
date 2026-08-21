import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";

import { ColumnWorkspace } from "./features/workspace/ColumnWorkspace";

export function mountColumnWorkspace(rootElement: HTMLElement): Root {
  document.title = "Workspace";
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      <ColumnWorkspace />
    </StrictMode>
  );
  return root;
}
