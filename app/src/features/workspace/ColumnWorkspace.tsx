/** Renders the fixed-width column workspace without owning workspace behavior. */
import "./column-workspace.css";

export function ColumnWorkspace() {
  return (
    <main className="column-workspace" aria-label="Workspace">
      <section className="column-workspace__column" aria-labelledby="column-users">
        <h2 id="column-users">Users</h2>
      </section>
      <section className="column-workspace__column" aria-labelledby="column-projects">
        <h2 id="column-projects">Projects</h2>
      </section>
      <section className="column-workspace__column" aria-labelledby="column-jobs">
        <h2 id="column-jobs">Jobs / Analyses</h2>
      </section>
      <section className="column-workspace__column" aria-labelledby="column-providers">
        <h2 id="column-providers">Providers</h2>
      </section>
      <section className="column-workspace__column" aria-labelledby="column-attempts">
        <h2 id="column-attempts">Attempts</h2>
      </section>
      <section className="column-workspace__column" aria-labelledby="column-results">
        <h2 id="column-results">Results</h2>
      </section>
    </main>
  );
}
