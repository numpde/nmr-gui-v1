import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useRef, useState, type ReactNode } from "react";
import { NotificationQueue } from "/src/ui/NotificationQueue";
import { ReferenceNotificationContext, useNotificationQueue } from "/src/ui/use-notification-queue";
import { ResultDetails } from "/src/features/result-details/ResultDetails";
import { JobSummaryFacts } from "/src/features/job-details/JobSummaryFacts";
import { OpaqueIdentifier } from "/src/ui/OpaqueIdentifier";
import { DetailFacts } from "/src/ui/DetailFacts";
import { InteractiveCard } from "/src/features/workspace/InteractiveCard";
import { StatusDisplay } from "/src/ui/StatusDisplay";
import { ColumnFilter } from "/src/features/workspace/ColumnFilter";
import { useColumnFilter } from "/src/features/workspace/use-column-filter";
import "/src/features/workspace/column-workspace.css";

/** Use the real page notification owner around isolated production cards. */
function NotificationScope({ children }: { children: ReactNode }) {
  const notifications = useNotificationQueue();
  const page = useRef<HTMLDivElement>(null);
  return <ReferenceNotificationContext.Provider value={notifications.showReference}>
    <div ref={page} tabIndex={-1}>{children}</div>
    <NotificationQueue queue={notifications.queue} dismiss={notifications.dismiss}
      restorePageFocus={() => page.current?.focus()} />
  </ReferenceNotificationContext.Provider>;
}

let root;

function FilteredCollection({ count, suggestions }) {
  const filter = useColumnFilter("performance-fixture");
  const items = Array.from({ length: count }, (_, index) => ({
    id: index,
    title: index === 0 ? "only-match" : `record-${index}`,
    reference: `reference:sha256:${index.toString(16).padStart(64, "0")}`
  }));
  return <div className="column-workspace-root" style={{ fontFamily: "Arial, sans-serif", width: 360 }}>
    <ColumnFilter value={filter.value} onChange={filter.onChange} suggestions={suggestions} />
    <div className="column-workspace__content">
      {items.filter(item => filter.matches([item.title, item.reference])).map(item =>
        <InteractiveCard key={item.id} reference={{ value: item.reference, label: "Record reference" }} heading={item.title} activation={{
          label: `Select ${item.title}`, disabled: false, selected: false, onActivate: () => {}
        }}>
          <DetailFacts>
            <dt>Source</dt><dd><OpaqueIdentifier value={`source:${item.reference}`} label="Source reference" /></dd>
          </DetailFacts>
        </InteractiveCard>)}
    </div>
  </div>;
}

export function showFilteredCollection(count, suggestions) {
  root?.unmount();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  flushSync(() => root.render(<NotificationScope><FilteredCollection count={count} suggestions={suggestions} /></NotificationScope>));
}
function Fixture({ value, copy, width, font, neighbors = false, inline = false }) {
  const [activations, setActivations] = useState(0);
  return <div className="column-workspace-root" style={{ fontFamily: font }}>
    <main className="column-workspace-viewport"><div className="column-workspace">
      <section className="column-workspace__column" style={{ width, minWidth: 0 }}>
        <div className="column-workspace__content">
          <InteractiveCard reference={null} id="identifier-card" heading={neighbors ? <strong><StatusDisplay mark="failure" label="Failed" /></strong> : "Attempt"} activation={{
            label: "Open Attempt", disabled: false, selected: false,
            onActivate: () => setActivations(count => count + 1)
          }}>
            {inline ? <p id="inline-proof"><span>Before </span><OpaqueIdentifier value={value} label="inline reference" copy="never" /><span> after.</span></p> : <DetailFacts>
              <dt></dt><dd aria-label="Reference">
                <OpaqueIdentifier value={value} label="Attempt reference" copy={copy} />
              </dd>
              {neighbors ? <>
                <dt data-alignment-label="updated">Updated</dt><dd><span data-alignment-value="updated">2 hours ago</span></dd>
                <dt data-alignment-label="started">Started</dt><dd><span data-alignment-value="started">2 hours ago</span></dd>
              </> : null}
              {neighbors ? null : <><dt>Size</dt><dd>123 bytes</dd></>}
            </DetailFacts>}
          </InteractiveCard>
          <output aria-label="Card activations">{activations}</output>
        </div>
      </section>
    </div></main>
  </div>;
}
export function show(value, copy = "always", width = 320, font = "Arial, sans-serif", hidden = false, inline = false) {
  root?.unmount();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  host.hidden = hidden;
  root = createRoot(host);
  flushSync(() => root.render(<NotificationScope><Fixture {...{ value, copy, width, font, inline }} /></NotificationScope>));
}

export function showLinked(value) {
  root?.unmount();
  const host = document.createElement("div");
  host.style.width = "240px";
  document.body.replaceChildren(host);
  root = createRoot(host);
  const references = Array.isArray(value) ? value : [value];
  flushSync(() => root.render(<NotificationScope>{references.map(reference =>
    <ResultDetails key={reference} reference={reference} mode="summary" href="#result" />
  )}</NotificationScope>));
}

export function showResultSummary(width = 320) {
  root?.unmount();
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.replaceChildren(host);
  const hash = "0123456789abcdef".repeat(4);
  root = createRoot(host);
  flushSync(() => root.render(<NotificationScope><ResultDetails mode="summary" href="#result"
    reference={`analysis_result:sha256:${hash}`} facts={{
      providerRef: "provider:nmrpeak-fw-a", executionAttemptRef: `execution_attempt:sha256:${hash}`,
      createdAt: "2026-11-01T12:00:00Z", resultSchemaId: "nmrpeak.structure_candidates.result.v1",
      resultByteLength: 1162, resultFingerprint: `sha256:${hash}`
    }} /></NotificationScope>));
}

/** Neighboring real fact rows expose column and baseline regressions hidden by an isolated identifier. */
export function showAlignment({ width = 520, font = "Arial, sans-serif", textScale = 1 } = {}) {
  root?.unmount();
  document.documentElement.style.fontSize = `${16 * textScale}px`;
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  root = createRoot(host);
  flushSync(() => root.render(<NotificationScope><Fixture
    value={`execution_attempt:sha256:${"Wi1m".repeat(16)}36b6`}
    copy="always" width={width} font={font} neighbors
  /></NotificationScope>));
}


export function showDetails() {
  root?.unmount();
  const host = document.createElement("div");
  host.style.width = "1800px";
  document.body.replaceChildren(host);
  root = createRoot(host);
  const hash = "0123456789abcdef".repeat(4);
  const values = {
    attempt: `execution_attempt:sha256:${hash}`,
    fingerprint: `sha256:${hash}`,
    provider: "provider:secs-fw-mock"
  };
  flushSync(() => root.render(<NotificationScope><>
    <ResultDetails reference={`analysis_result:sha256:${hash}`} mode="detail" facts={{
      providerRef: values.provider, executionAttemptRef: values.attempt,
      createdAt: "2026-11-01T12:00:00Z", resultSchemaId: "secs.mock_runner.result.v1",
      resultByteLength: 127, resultFingerprint: values.fingerprint
    }} />
    <JobSummaryFacts facts={{ state: "open",
      analysisKindRef: "mol_from_1h_spectrum_formula", createdAt: "2026-11-01T12:00:00Z" }} />
  </></NotificationScope>));
  return values;
}
