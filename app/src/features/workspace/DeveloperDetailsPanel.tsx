import { RelativeTime } from "../RelativeTime";
import type { DeveloperDetailsPanelModel } from "./developer-details-panel-model";

export type DeveloperDetailsPanelProps = Readonly<{
  model: DeveloperDetailsPanelModel;
}>;

export function DeveloperDetailsPanel({ model }: DeveloperDetailsPanelProps) {
  return (
    <details className="developer-panel">
      <summary>Developer details</summary>
      <div className="developer-panel-body">
        <div className="developer-panel-explanation">
          <p>
            Up to {model.retentionLimit} redacted signed-request records
            are retained in this tab; request and response bodies are excluded.
          </p>
        </div>
        <label className="preview-block">
          <span>
            Latest request and response details
            {model.latest.startedAt === null ? null : (
              <> · <RelativeTime timestamp={model.latest.startedAt} /></>
            )}
          </span>
          <textarea
            readOnly
            aria-label="Request and response details"
            value={model.latest.text}
          />
        </label>
        <section
          className="developer-request-section"
          aria-labelledby="developer-request-history-heading"
        >
          <div className="developer-request-heading">
            <h3 id="developer-request-history-heading">Request history</h3>
            <span>
              {model.retainedCount} / {model.retentionLimit} retained
            </span>
          </div>
          <div className="developer-request-history">
            {model.earlier.length === 0 ? (
              <p className="developer-history-empty">
                {model.historyEmptyMessage}
              </p>
            ) : model.earlier.map((entry, index) => (
              <label className="preview-block" key={entry.requestRunId}>
                <span>
                  {entry.heading} ·{" "}
                  <RelativeTime timestamp={entry.startedAt} />
                </span>
                <textarea
                  readOnly
                  aria-label={`Earlier request and response details ${index + 1}`}
                  value={entry.text}
                />
              </label>
            ))}
          </div>
        </section>
      </div>
    </details>
  );
}
