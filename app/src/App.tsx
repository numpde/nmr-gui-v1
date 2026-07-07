import "./styles/app.css";

export function App() {
  return (
    <main className="app-shell">
      <section className="diagnostic-panel" aria-labelledby="app-title">
        <div>
          <p className="eyebrow">NMR API v1</p>
          <h1 id="app-title">Auth diagnostic</h1>
          <p className="summary">
            Credential state, signing preview, and API probe results will live
            here as the operational workflow is built out.
          </p>
        </div>
        <div className="placeholder-grid" aria-label="Workflow status">
          <span>Credential not loaded</span>
          <span>Signing preview unavailable</span>
          <span>Probe not run</span>
        </div>
      </section>
    </main>
  );
}
