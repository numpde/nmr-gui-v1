import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useState } from "react";
import { ResultDetails } from "/src/features/result-details/ResultDetails";
import { OpaqueIdentifier } from "/src/ui/OpaqueIdentifier";
import { DetailFacts } from "/src/ui/DetailFacts";
import { InteractiveCard } from "/src/features/workspace/InteractiveCard";
import "/src/features/workspace/column-workspace.css";

let root;
function Fixture({ value, copy, width, font }) {
  const [activations, setActivations] = useState(0);
  return <div className="column-workspace-root" style={{ fontFamily: font }}>
    <main className="column-workspace-viewport"><div className="column-workspace">
      <section className="column-workspace__column" style={{ width, minWidth: 0 }}>
        <div className="column-workspace__content">
          <InteractiveCard id="identifier-card" heading="Attempt" activation={{
            label: "Open Attempt", disabled: false, selected: false,
            onActivate: () => setActivations(count => count + 1)
          }}>
            <DetailFacts><dt>Reference</dt><dd>
              <OpaqueIdentifier value={value} label="Attempt reference" copy={copy} />
            </dd></DetailFacts>
          </InteractiveCard>
          <output aria-label="Card activations">{activations}</output>
        </div>
      </section>
    </div></main>
  </div>;
}
export function show(value, copy = "always", width = 320, font = "Arial, sans-serif") {
  root?.unmount();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  flushSync(() => root.render(<Fixture {...{ value, copy, width, font }} />));
}

export function showLinked(value) {
  root?.unmount();
  const host = document.createElement("div");
  host.style.width = "240px";
  document.body.replaceChildren(host);
  root = createRoot(host);
  flushSync(() => root.render(<ResultDetails reference={value} mode="summary" href="#result" />));
}
