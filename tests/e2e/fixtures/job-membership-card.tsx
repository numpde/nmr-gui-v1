import { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { JobMembershipCard } from "/src/features/workspace/JobMembershipCard";
import { DetailFacts } from "/src/ui/DetailFacts";
import { providerIdentityColor } from "/src/ui/identity-color";
import "/src/features/workspace/column-workspace.css";

let root;

function Fixture({ noun, editing, disabled, loading = false, unknown = false, initialSelected = false }) {
  const [selected, setSelected] = useState(initialSelected);
  const [changes, setChanges] = useState(0);
  const [navigations, setNavigations] = useState(0);
  const [information, setInformation] = useState(0);
  return <div className="column-workspace-root"><main className="column-workspace-viewport">
    <div className="column-workspace"><section className="column-workspace__column" style={{ width: "20rem" }}>
      <div className="column-workspace__content">
        <JobMembershipCard reference={null} id="selection-fixture" heading={`${noun} card`}
          identityColor={providerIdentityColor("provider:fixture", 0)}
          {...(noun === "upload" ? { browsingActivation: {
            label: "Show Upload details", disabled: false, selected: false,
            onActivate: () => setNavigations(value => value + 1)
          } } : {})}
          choice={{ selected: unknown ? null : selected, loading, editing, disabled, saving: false, unconfirmed: false,
            label: `Use this ${noun}`, onChange: next => {
              setSelected(next); setChanges(value => value + 1);
            } }}>
          {membership => <>
            <p>Offering description</p>
            <DetailFacts>{membership}</DetailFacts>
            <button onClick={() => setInformation(value => value + 1)}>Information</button>
            <a href="#documentation">Documentation</a>
          </>}
        </JobMembershipCard>
        <output aria-label="Membership changes">{changes}</output>
        <output aria-label="Details opened">{navigations}</output>
        <output aria-label="Information opened">{information}</output>
      </div>
    </section></div>
  </main></div>;
}

export function show(noun, editing = true, disabled = false, { loading = false, unknown = false, initialSelected = false } = {}) {
  root?.unmount();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  flushSync(() => root.render(<Fixture noun={noun} editing={editing} disabled={disabled} loading={loading} unknown={unknown} initialSelected={initialSelected} />));
}
