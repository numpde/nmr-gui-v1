// @vitest-environment jsdom
import { relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { formatMessageFindings, htmlMessageInventory, htmlReaderTerminologyFindings, readerTerminologyFindings, inspectApplicationMessages, inspectUserMessages } from "./user-message-policy";

const APP_ROOT = process.cwd();
const FIXTURE_ROOT = "/message-policy/src";

function fixtureProgram(sources: Readonly<Record<string, string>>): ts.Program {
  const options: ts.CompilerOptions = { allowJs: true, jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2023, strict: true };
  const names = Object.keys(sources).map((name) => resolve(FIXTURE_ROOT, name));
  const host = ts.createCompilerHost(options);
  const originalGetSourceFile = host.getSourceFile.bind(host);
  const originalFileExists = host.fileExists.bind(host);
  const originalReadFile = host.readFile.bind(host);
  const originalDirectoryExists = host.directoryExists?.bind(host);
  host.getCurrentDirectory = () => FIXTURE_ROOT;
  host.directoryExists = (directory) => names.some((name) => name.startsWith(`${directory}/`)) ||
    (originalDirectoryExists?.(directory) ?? false);
  host.realpath = (file) => file;
  host.fileExists = (file) => sources[relative(FIXTURE_ROOT, file)] !== undefined || originalFileExists(file);
  host.readFile = (file) => sources[relative(FIXTURE_ROOT, file)] ?? originalReadFile(file);
  host.getSourceFile = (file, version, onError, createNew) => {
    const text = sources[relative(FIXTURE_ROOT, file)];
    return text === undefined ? originalGetSourceFile(file, version, onError, createNew)
      : ts.createSourceFile(file, text, version, true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : file.endsWith(".js") ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  };
  return ts.createProgram(names, options, host);
}

function inspectFixture(sources: Readonly<Record<string, string>>) {
  return inspectUserMessages(fixtureProgram(sources), Object.keys(sources).map((name) => resolve(FIXTURE_ROOT, name)));
}

type Mutation = Readonly<{ name: string; guideline: string; rule: string; sources: Readonly<Record<string, string>> }>;
const explanation = "The request outcome is unknown because the connection closed before confirmation arrived. Refresh the resource before submitting another request, and report the reference if the outcome remains unknown.";

// This is a declared mutation benchmark, not an estimate of recall for unbounded semantic violations.
const mutations: readonly Mutation[] = [
  { name: "punctuated callback prose", guideline: "reader terminology", rule: "reader-terminology", sources: { "message.ts": 'function consume(message: string) {} consume("[User] credential is unavailable.");' } },
  { name: "interpolated callback prose", guideline: "reader terminology", rule: "reader-terminology", sources: { "message.ts": 'function consume(message: string) {} consume(`${reference}: user credential unavailable.`);' } },
  { name: "exception map prose", guideline: "reader terminology", rule: "reader-terminology", sources: { "import.ts": 'const ERROR_REASONS = { unsupported: "The user credential is unsupported." }; consume(ERROR_REASONS);' } },
  { name: "callback prose", guideline: "reader terminology", rule: "reader-terminology", sources: { "service.ts": 'function consume(message: string) {} consume("A user import started.");' } },
  { name: "third-person reader", guideline: "reader terminology", rule: "reader-terminology", sources: { "Panel.tsx": "<p>The user can retry.</p>" } },
  { name: "accessible action", guideline: "reader terminology", rule: "reader-terminology", sources: { "Panel.tsx": "<button aria-label=\"Add User\" />" } },
  { name: "uppercase plural", guideline: "reader terminology", rule: "reader-terminology", sources: { "Panel.tsx": "<h2>USERS</h2>" } },
  { name: "possessive reader", guideline: "reader terminology", rule: "reader-terminology", sources: { "Panel.tsx": "<p>Choose this user's credential.</p>" } },
  { name: "word split by JSX", guideline: "reader terminology", rule: "reader-terminology", sources: { "Panel.tsx": "<p>Use<em>r</em></p>" } },
  { name: "template reader", guideline: "reader terminology", rule: "reader-terminology", sources: { "Panel.tsx": "<p>{`Select a user for ${reference}.`}</p>" } },
  { name: "startup reader", guideline: "reader terminology", rule: "reader-terminology", sources: { "startup.js": "document.body.textContent = \"The user must reload.\";" } },
  { name: "another feature owns the sentence", guideline: "shared owner", rule: "cross-feature-copy", sources: {
    "features/jobs/job-presentation.ts": 'export const FAILURE_MESSAGE = "The request failed.";',
    "features/uploads/Panel.tsx": 'import { FAILURE_MESSAGE } from "../jobs/job-presentation"; export const Panel = () => <p>{FAILURE_MESSAGE}</p>;'
  } },
  { name: "orphaned definition", guideline: "discoverability", rule: "unused-copy", sources: { "features/jobs/job-presentation.ts": 'export const FAILURE_MESSAGE = "The request failed.";' } },
  { name: "imported prose defines type", guideline: "semantic state", rule: "copy-in-type", sources: {
    "copy.ts": 'export const NO_REPORT_MESSAGE = "No report has reached the API.";',
    "state.ts": 'import { NO_REPORT_MESSAGE } from "./copy"; export type Evidence = { message: typeof NO_REPORT_MESSAGE };'
  } },
  { name: "single-word label defines type", guideline: "semantic state", rule: "copy-in-type", sources: { "Panel.tsx": 'const STATE_LABEL = "Paused"; type State = typeof STATE_LABEL; export const Panel = () => <p>{STATE_LABEL}</p>;' } },
  { name: "label property defines type", guideline: "semantic state", rule: "copy-in-type", sources: {
    "state.ts": 'const view = { label: "Paused" } as const; export type State = typeof view.label;'
  } },
  { name: "literal assertion on label", guideline: "semantic state", rule: "copy-in-type", sources: {
    "state.ts": 'const view = { label: "Loading uploads" as const }; export type State = typeof view.label;'
  } },
  { name: "local alias defines type", guideline: "semantic state", rule: "copy-in-type", sources: {
    "state.ts": 'const STATE_LABEL = "Loading"; const current = STATE_LABEL; export type State = typeof current;'
  } },
  { name: "renamed import compared with lowercase wording", guideline: "semantic decisions", rule: "copy-in-control", sources: {
    "copy.ts": 'export const STATUS_LABEL = "loading";',
    "view.ts": 'import { STATUS_LABEL as caption } from "./copy"; export const busy = caption === "loading";'
  } },
  { name: "direct equality", guideline: "semantic decisions", rule: "copy-in-control", sources: { "Panel.tsx": 'export const Panel = () => <>{a.message === b.message ? null : <p>{a.message}</p>}</>;' } },
  { name: "single-word message comparison", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function failed(error) { return error.message === "Failed"; }' } },
  { name: "local constant compared to message", guideline: "semantic decisions", rule: "copy-in-control", sources: {
    "model.ts": 'const marker = "Request failed"; export function failed(error: Error) { return marker === error.message; }'
  } },
  { name: "computed message properties", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function same(a, b) { return a["message"] === b["message"]; }' } },
  { name: "equality outside JSX", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function visible(a, b) { return a.message !== b.message; }' } },
  { name: "aliased message", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function visible(a, b) { const text = a.message; return text === b.message; }' } },
  { name: "destructured message", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function visible(a, b) { const { message: text } = a; return text === b.message; }' } },
  { name: "word matching", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function retry(error) { return error.message.includes("retry"); }' } },
  { name: "prefix matching", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function retry(error) { return error.message.startsWith("Request failed"); }' } },
  { name: "switch classification", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function retry(error) { switch (error.message) { case "Failed": return true; } }' } },
  { name: "regex classification", guideline: "semantic decisions", rule: "copy-in-control", sources: { "model.ts": 'export function retry(error) { return /retry/i.test(error.message); }' } },
];

describe("GUI message guidelines", () => {
  it("detects at least 95% of the declared guideline-violation mutations", () => {
    const results = mutations.map((mutation) => ({ ...mutation,
      caught: inspectFixture(mutation.sources).findings.some(({ rule }) => rule === mutation.rule) }));
    const missed = results.filter(({ caught }) => !caught)
      .map(({ name, guideline }) => `${guideline}: ${name}`);
    console.info(`Guideline mutation detection: ${mutations.length - missed.length}/${mutations.length}; missed: ${missed.join("; ") || "none"}`);
    expect((mutations.length - missed.length) / mutations.length, `Missed: ${missed.join("; ")}`).toBeGreaterThanOrEqual(0.95);
    for (const guideline of new Set(results.map((result) => result.guideline))) {
      const group = results.filter((result) => result.guideline === guideline);
      expect(group.filter(({ caught }) => caught).length / group.length, guideline).toBeGreaterThanOrEqual(0.95);
    }
  }, 30_000);

  it("keeps repeated wording discoverable across independently authored sources", () => {
    const report = inspectFixture({
      "Panel.tsx": `
        <p>The request <em>could not</em> complete.</p>;
        <button aria-label="Retry loading attempts">Retry</button>;
        <Disclosure buttonLabel="Show more details" />;
        <input placeholder="Describe the upload" />;
        <p>{busy ? "Loading uploads" : null}</p>;
        <Collection labels={{ loading: "Loading uploads" }} />;
        <p>{\`Request \${ref} was not confirmed.\`}</p>;
        <p>The workspace could not start.</p>;
        <p>${explanation}</p>;
      `,
      "other.tsx": '<p>The request could not complete.</p>;',
      "startup.js": 'document.body.textContent = "The workspace could not start.";',
      "events.ts": `
        export const A = { message: "Refresh before submitting again." };
        const FAILURE_MESSAGES = { timeout: "The request timed out." };
        consume(FAILURE_MESSAGES);
        throw new Error("The credential could not be loaded.");
        ports.reportIssue("The request could not complete.");
        function reportIssue(ref: string, message: string) {}
        reportIssue("upload:one", "No receipt was received.");
        const message = "No acknowledgement was received.";
        send(message);
      `
    });
    expect(report.findings).toEqual([]);
    expect(report.inventory.map(({ text }) => text).sort()).toEqual([
      "The request could not complete.", "Retry loading attempts", "Retry", "Show more details",
      "Describe the upload", "Loading uploads", "Loading uploads", "Request \uFFFC was not confirmed.",
      "The workspace could not start.", explanation, "The request could not complete.",
      "The workspace could not start.", "Refresh before submitting again.", "The request timed out.",
      "The credential could not be loaded.", "The request could not complete.",
      "No receipt was received.", "No acknowledgement was received."
    ].sort());
  });

  it("preserves local copy, shared copy, service text and machine contracts", () => {
    const sources = {
      "features/jobs/helpers.ts": 'export const JOB_LABEL = "Recent jobs";',
      "features/jobs/Title.tsx": 'import { JOB_LABEL } from "./helpers"; export const Title = () => <h1>{JOB_LABEL}</h1>;',
      "features/jobs/job-presentation.ts": 'export const FAILURE_MESSAGE = "The request could not be completed.";',
      "features/jobs/First.tsx": 'import { FAILURE_MESSAGE } from "./job-presentation"; export const First = () => <p>{FAILURE_MESSAGE}</p>;',
      "features/jobs/Second.tsx": 'import { FAILURE_MESSAGE } from "./job-presentation"; export const Second = () => <p>{FAILURE_MESSAGE}</p>;',
      "features/jobs/Local.tsx": 'export const Local = () => <input placeholder="Describe this Job" />;',
      "wire.ts": 'const AUTH = "Bearer token"; type Auth = typeof AUTH; type Header = "Content Type" | "Accept Language";',
      "empty.ts": 'export function empty(error: Error) { return error.message === ""; }',
      "inline-code.ts": 'export function invalid(error: Error) { return error.message === "ERR_INVALID"; }',
      "protocol.ts": 'const SCHEMA_ID = "https://api.example.test/schema"; type Response = { schemaId: typeof SCHEMA_ID }; const ERROR_CODE = "ERR_INVALID"; export function invalid(error: Error) { return error.message === ERROR_CODE; }',
      "Data.tsx": 'const OPEN_CODE = "Open"; type Mode = typeof OPEN_CODE; export const Panel = ({ left, right }) => <p>{left.description === right.description || left.label === right.label ? "Open" : null}</p>;',
      "DataAliases.ts": 'export function unchanged(left, right) { const { description: prior } = left; const { description: next } = right; return prior === next; }',
      "LocalOutcome.ts": 'export function outcome() { const message = "Local outcome only."; const label = "Inspect this result" as const; return { message, label }; }',
      "features/jobs/job-view.ts": 'export const DELETED_MESSAGE = "The Job was removed.";',
      "features/jobs/Deleted.tsx": 'import { DELETED_MESSAGE } from "./job-view"; export const Deleted = () => <p>{DELETED_MESSAGE}</p>;',
      "features/jobs/Notice.tsx": 'import { DELETED_MESSAGE } from "./job-view"; export const Notice = () => <p>{DELETED_MESSAGE}</p>;',
      "InternalA.tsx": 'export const A = () => <Control mode={busy ? "busy" : "ready"} aria-busy={busy ? "true" : "false"} onClick={() => send("ready")} />;',
      "InternalB.tsx": 'export const B = () => <Control mode={busy ? "busy" : "ready"} aria-busy={busy ? "true" : "false"} onClick={() => send("ready")} />;',
      "ToneA.ts": 'ports.reportIssue("Only the first message.", "error");',
      "ToneB.ts": 'ports.reportIssue("Only the second message.", "error");',
      "Plural.ts": 'function firstMessage(n) { return `First resource${n === 1 ? "" : "s"}`; } function secondMessage(n) { return `Second resource${n === 1 ? "" : "s"}`; } consume(firstMessage(1), secondMessage(2));',
      "Opaque.tsx": 'export const Opaque = () => <code>principal:user:example</code>;',
      "Registry.ts": 'const registry = { "User settings": internalHandler }; consume(registry);',
      "Identity.tsx": 'const user = { name: "principal:user:example" }; export const Identity = () => <p>{user.name}</p>;',
      "ServiceText.tsx": 'export const ServiceText = ({ response }) => <p>{response.providerFailure.message}</p>;',
    };
    expect(formatMessageFindings(inspectFixture(sources).findings, FIXTURE_ROOT)).toEqual([]);
  });

  it("generates definitions and resolved consumers directly from source", () => {
    const definitionSource = '// 🧪\nexport const JOB_HINT = "Describe the Job";';
    const report = inspectFixture({
      "features/jobs/job-hints.ts": definitionSource,
      "features/jobs/Panel.tsx": 'import { JOB_HINT as hint } from "./job-hints"; export const Panel = () => <input placeholder={hint} />;'
    });
    expect(report.inventory).toContainEqual(expect.objectContaining({ text: "Describe the Job", owner: "JOB_HINT",
      file: resolve(FIXTURE_ROOT, "features/jobs/job-hints.ts"), consumers: [resolve(FIXTURE_ROOT, "features/jobs/Panel.tsx")] }));
    const definition = report.inventory.find(({ owner }) => owner === "JOB_HINT")!;
    expect(definitionSource.slice(definition.source!.start, definition.source!.end)).toBe('"Describe the Job"');
  });

  it("inventories static HTML and checks reader terminology across inline elements", () => {
    const html = htmlMessageInventory([
      { file: "about.html", content: '<a href="/">Open the workspace</a><script>const text = "Ignore script content";</script>' },
      { file: "providers.html", content: '<a href="/" target="_blank">Open the workspace</a>' }
    ], (content) => new DOMParser().parseFromString(content, "text/html"));
    expect(html.map(({ file, text }) => [file, text])).toEqual([
      ["about.html", "Open the workspace"], ["providers.html", "Open the workspace"]
    ]);
    const readerCopy = htmlMessageInventory([{ file: "index.html", content: '<p>A <em>user</em> can retry.</p><img alt="Users" />' }],
      (content) => new DOMParser().parseFromString(content, "text/html"));
    expect(readerTerminologyFindings(readerCopy).map(({ rule }) => rule)).toEqual(["reader-terminology", "reader-terminology"]);
    expect(htmlReaderTerminologyFindings([{ file: "split.html", content: '<p>Use<em>r</em></p><p>u<span>ser</span></p><code>principal:user:example</code>' }],
      (content) => new DOMParser().parseFromString(content, "text/html")).map(({ rule }) => rule)).toEqual(["reader-terminology", "reader-terminology"]);
    expect(htmlReaderTerminologyFindings([{ file: "boundaries.html", content: '<p>Use<code>x</code>r</p><p>Use<br>r</p><div>Use<div>r</div></div>' }],
      (content) => new DOMParser().parseFromString(content, "text/html"))).toEqual([]);
  });

  it("reports guideline findings throughout production source and static pages", () => {
    const report = inspectApplicationMessages(APP_ROOT, "/repo/app", (content) => new DOMParser().parseFromString(content, "text/html"));
    expect(formatMessageFindings(report.findings, APP_ROOT)).toEqual([]);
  }, 30_000);
});
