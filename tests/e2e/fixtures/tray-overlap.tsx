import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ColumnJobDetails } from "/src/features/workspace/ColumnJobDetails";
import { PreferenceControlDock } from "/src/ui/PreferenceControlDock";
import { InteractiveCard } from "/src/features/workspace/InteractiveCard";
import { SymbolButton } from "/src/ui/SymbolButton";
import "/src/features/workspace/column-workspace.css";

const noop = () => {};
let submissions = 0;

export function submissionCount() {
  return submissions;
}

export function showCardOverlap() {
  submissions = 0;
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  flushSync(() => createRoot(host).render(<div className="column-workspace-root">
    <PreferenceControlDock apiOrigin="https://api.example.test">{null}</PreferenceControlDock>
    <main className="column-workspace" aria-label="Workspace">
      <div className="column-workspace__content">
        <InteractiveCard heading="Selectable result"
          activation={{ label: "Select result", disabled: false, selected: false, onActivate: noop }}
          actions={<SymbolButton label="Result action" symbol="+" disabled={false} busy={false}
            onClick={() => { submissions += 1; }} />}>
          <p>Result contents</p>
        </InteractiveCard>
      </div>
    </main>
  </div>));
}

export function show() {
  submissions = 0;
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  flushSync(() => createRoot(host).render(<div className="column-workspace-root">
    <PreferenceControlDock apiOrigin="https://api.example.test">{null}</PreferenceControlDock>
    <main className="column-workspace-viewport" aria-label="Workspace" tabIndex={-1}>
      <div className="column-workspace">
        <section className="column-workspace__column">
          <header className="column-workspace__header"><h2>Jobs</h2></header>
          <div className="column-workspace__body" />
        </section>
        <section className="column-workspace__column" data-workspace-column="job-details">
          <header className="column-workspace__header"><h2>Job details</h2></header>
          <div className="column-workspace__body">
            <div className="column-workspace__content">
              <p style={{ minHeight: "70rem" }}>Earlier job details</p>
            </div>
            <ColumnJobDetails target="job-create" identityColorKey={0}
              jobCreate={{ model: {
                draft: { displayedProjectRef: "project:fixture", analysisKindRef: "analysis:fixture",
                  operationRef: "operation:fixture", description: "Submission overlap fixture",
                  specification: "Analysis input line\n".repeat(80), locked: false },
                mode: { kind: "editing", start: { status: "ready" } }
              }, actions: { onDescriptionChange: noop, onSpecificationChange: noop,
                onSubmit: () => { submissions += 1; } } }}
              selectedJob={{ model: { selected: null, unrelatedRecovery: null }, actions: {} }}
              selectedJobIsCurrent={false} selectedJobInputIsLoading={false}
              manualReadStatus="ready" providerSelection={{ visible: false, recovery: null }}
              providerSelectionActions={{}} providerSelectionEditActions={{}} attachments={null}
              stateUpdate={{ model: { kind: "hidden" }, actions: {} }}
              cancellation={{ model: { selectedAction: { kind: "hidden" }, cancellation: { kind: "idle" } }, actions: {} }}
              deletion={{ state: { status: "idle" }, actions: {} }}
              newFromSelected={{ disabled: false, onStart: noop }} />
          </div>
        </section>
        <section className="column-workspace__column">
          <header className="column-workspace__header"><h2>Attempts</h2></header>
          <div className="column-workspace__body" />
        </section>
        <section className="column-workspace__column">
          <header className="column-workspace__header"><h2>Results</h2></header>
          <div className="column-workspace__body" />
        </section>
      </div>
    </main>
  </div>));
}
