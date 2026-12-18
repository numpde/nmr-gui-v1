import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { InformationButton } from "/src/features/workspace/InformationButton";
import { NotificationQueue } from "/src/ui/NotificationQueue";
import { HelpNotificationContext, useNotificationQueue } from "/src/ui/use-notification-queue";
import { ProviderInfo } from "/src/features/workspace/ProviderInfo";
import { ColumnStateIndicator, ColumnStateSymbol } from "/src/features/workspace/ColumnStateIndicator";
import { CopyValueButton } from "/src/ui/CopyValueButton";
import { DetailCard } from "/src/ui/DetailCard";
import "/src/features/workspace/column-workspace.css";

let fixtureRoot: ReturnType<typeof createRoot> | undefined;

export function showColumnContainment(kind: "references" | "collection-feedback" | "action-feedback") {
  const root = resetFixture();
  flushSync(() => root.render(<div className="column-workspace-root">
    <main className="column-workspace-viewport" aria-label="Workspace">
      <div className="column-workspace">
        {[1, 2, 3, 4].map(column => <section key={column} className="column-workspace__column">
          <header className="column-workspace__header">Collection {column}</header>
          <div className="column-workspace__body">
            <div className="column-workspace__content">
              {Array.from({ length: 12 }, (_, record) => <DetailCard reference={null} key={record}>
                <p>{"Record details that wrap within their column. ".repeat(4)}</p>
                {kind === "references"
                  ? <CopyValueButton value={`record:${column}:${record}`} label="record reference" />
                  : kind === "collection-feedback"
                    ? <ColumnStateIndicator kind="loading" label="Reading record" />
                    : <button type="button" className="symbol-button" aria-label="Record action">
                        <ColumnStateSymbol kind="loading" label="Reading record" />
                      </button>}
              </DetailCard>)}
            </div>
          </div>
        </section>)}
      </div>
    </main>
  </div>));
}

function resetFixture() {
  fixtureRoot?.unmount();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  fixtureRoot = createRoot(host);
  return fixtureRoot;
}

export function showHelp(description: string, linked = false) {
  const root = resetFixture();
  flushSync(() => root.render(<HelpFixture description={description} linked={linked} />));
}

function HelpFixture({ description, linked }: { description: string; linked: boolean }) {
  const notices = useNotificationQueue();
  return <HelpNotificationContext.Provider value={notices.showHelp}>
    <main tabIndex={-1}>
      <div aria-label="Help scrollport"
        style={{ position: "fixed", top: "8px", left: "8px", width: "140px", height: "80px", overflow: "auto" }}>
        <div style={{ width: "800px", height: "600px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            Help
            {linked
              ? <ProviderInfo description={description} label="Fixture" />
              : <InformationButton description={description} label="Fixture" />}
          </div>
        </div>
      </div>
      <div style={{ position: "fixed", left: "8px", top: "104px" }}>
        <InformationButton label="Second fixture" description="Another explanation." />
      </div>
      <button style={{ position: "fixed", right: "8px", top: "8px" }}>Outside</button>
    </main>
    <NotificationQueue queue={notices.queue} dismiss={notices.dismiss}
      restorePageFocus={() => document.querySelector<HTMLElement>("main")?.focus()} />
  </HelpNotificationContext.Provider>;
}

export function showStateLabels(kind: "empty" | "loading" | "unknown") {
  const root = resetFixture();
  flushSync(() => root.render(<div className="column-workspace-root">
    <main className="column-workspace-viewport" aria-label="Workspace">
      <div className="column-workspace">
        {["Collection", "Action"].map((name) => <section key={name} className="column-workspace__column">
          <header className="column-workspace__header">{name}</header>
          <div className="column-workspace__body">
            <div className="column-workspace__content">
              <p style={{ minHeight: "70rem" }}>Scrollable content</p>
              {name === "Collection"
                ? <ColumnStateIndicator kind={kind} label="Collection feedback" />
                : <button type="button" className="symbol-button" aria-label="Fixture action">
                    <ColumnStateSymbol kind={kind} label="Action feedback" />
                  </button>}
            </div>
          </div>
        </section>)}
      </div>
    </main>
  </div>));
}
