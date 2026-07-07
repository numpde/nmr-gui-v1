import "./styles/app.css";

export function App() {
  return (
    <main className="app-shell">
      <section className="diagnostic-panel" aria-labelledby="app-title">
        <div>
          <p className="eyebrow">NMR API v1</p>
          <h1 id="app-title">Auth diagnostic</h1>
        </div>
        <ul className="state-list" aria-label="Workflow state">
          <li>
            <span>Credential</span>
            <strong>Not loaded</strong>
          </li>
          <li>
            <span>Signing preview</span>
            <strong>Unavailable</strong>
          </li>
          <li>
            <span>API probe</span>
            <strong>Not run</strong>
          </li>
        </ul>
      </section>
    </main>
  );
}
