import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { InformationTooltip } from "/src/features/workspace/InformationTooltip";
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

export function showTooltip(placement: string, description: string, linked: boolean) {
  const root = resetFixture();
  const bottom = placement === "bottom-right";
  flushSync(() => root.render(<>
    <div style={{ position: "fixed", width: "80px", height: "40px", overflow: "hidden",
      ...(bottom ? { bottom: "8px", right: "8px" } : { top: "8px", left: "8px" }) }}>
      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
        Help
        {linked
          ? <ProviderInfo description={description} label="Fixture" tooltipId="fixture-help" />
          : <InformationTooltip description={description} label="Fixture" tooltipId="fixture-help" />}
      </div>
    </div>
    <button style={{ position: "fixed", right: "8px", top: "8px" }}>Outside</button>
  </>));
}

export function showMovingHelp() {
  const root = resetFixture();
  flushSync(() => root.render(<div aria-label="Help scrollport"
    style={{ position: "fixed", inset: "8px", overflow: "auto" }}>
    <div style={{ height: "180px" }} />
    <InformationTooltip label="Moving fixture" tooltipId="fixture-help"
      description={"Long explanatory help must remain readable and scrollable. ".repeat(40)} />
    <div style={{ height: "700px" }} />
  </div>));
}

export function showNestedHelp(direction: "ltr" | "rtl", linked: boolean) {
  const root = resetFixture();
  const description = "See https://api.example.test/help. " +
    "Long explanatory help must remain readable and scrollable. ".repeat(40);
  flushSync(() => root.render(<div aria-label="Help scrollport"
    style={{ position: "fixed", left: "120px", top: "60px", width: "400px", height: "280px",
      overflow: "auto", direction: "ltr" }}>
    <div style={{ position: "relative", width: "1000px", height: "900px" }}>
      <div dir={direction} style={{ position: "absolute", top: "100px", left: direction === "rtl" ? "360px" : "180px" }}>
        {linked
          ? <ProviderInfo description={description} label="Moving fixture" tooltipId="fixture-help" />
          : <InformationTooltip description={description} label="Moving fixture" tooltipId="fixture-help" />}
      </div>
    </div>
  </div>));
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
