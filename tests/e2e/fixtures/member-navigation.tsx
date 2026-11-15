import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ColumnSelectionSummary } from "/src/features/workspace/ColumnSelectionSummary";
import { DetailCard } from "/src/ui/DetailCard";
import { InteractiveCard } from "/src/features/workspace/InteractiveCard";
import { ProgressiveText } from "/src/features/workspace/ProgressiveText";
import { analysisIdentityColor } from "/src/ui/identity-color";
import { workspaceMemberId } from "/src/features/workspace/workspace-member-id";
import "/src/features/workspace/column-workspace.css";

const members = [
  { reference: "first", label: "Shared description" },
  { reference: "second", label: "Shared description" },
  { reference: "unloaded" },
  { reference: "long", label: "A long member description. ".repeat(40) }
];

function Column({ id, children }) {
  return <section className="column-workspace__column" data-workspace-column={id}>
    <header className="column-workspace__header"><h2>{id}</h2></header>
    <div className="column-workspace__body"><div className="column-workspace__content">{children}</div></div>
  </section>;
}

export function show() {
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  flushSync(() => createRoot(host).render(<div className="column-workspace-root">
    <main className="column-workspace-viewport" aria-label="Workspace">
      <div className="column-workspace">
        {["provider", "upload"].map(noun => <Column key={noun} id={`${noun}s`}>
          <div style={{ height: "70rem", flexShrink: 0 }}>Earlier directory entries</div>
          {members.map(member => noun === "upload" ? <InteractiveCard
            reference={{ value: member.reference, label: "Upload reference" }}
            key={member.reference} id={workspaceMemberId(noun, member.reference)}
            activation={{ label: `Select ${member.reference}`, disabled: false, selected: false,
              onActivate: () => { throw new Error("Navigation must not select an Upload"); } }}
            heading={member.label ?? member.reference}>
            <p>Upload card</p>
          </InteractiveCard> : <DetailCard reference={null} key={member.reference}
            id={workspaceMemberId(noun, member.reference)} tabIndex={-1}>
            <ProgressiveText
              text={member.label ?? member.reference}
              label={`${member.reference} provider offering`}
            />
          </DetailCard>)}
          <div style={{ height: "70rem", flexShrink: 0 }}>Later directory entries</div>
        </Column>)}
        <Column id="job-details">
          {["provider", "upload"].map(noun => <DetailCard reference={null} key={noun} style={analysisIdentityColor("analysis:fixture", 0)}><ColumnSelectionSummary
            noun={noun} members={members} navigateMembers /></DetailCard>)}
        </Column>
      </div>
    </main>
  </div>));
}
