import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { allFiles } from "./source-files";

const SOURCE_ROOT = join(process.cwd(), "src");
const FEATURES_ROOT = join(SOURCE_ROOT, "features");
const WORKSPACE_ROOT = join(FEATURES_ROOT, "workspace");
const sourceFiles = allFiles(FEATURES_ROOT).filter(isSourceFile);

type ImportEdge = Readonly<{ source: string; target: string }>;

describe("feature boundaries", () => {
  it("resolves every local production import", () => {
    expect(sourceFiles.flatMap((path) => localImports(path)
      .filter(({ target }) => !existsSync(target))
      .map(({ source }) => `${display(path)} imports missing ${source}`)
    )).toEqual([]);
  });

  it("keeps network transport outside feature modules", () => {
    expect(sourceFiles.flatMap((path) => syntaxViolations(
      path,
      isDirectFetchCall,
      "calls fetch directly"
    ))).toEqual([]);
  });

  it("routes API execution through named browser port adapters", () => {
    const nonAdapters = sourceFiles.filter((path) =>
      !/^browser-[a-z-]+-ports\.ts$/.test(basename(path))
    );
    expect(nonAdapters.flatMap(executionRunnerImportViolations)).toEqual([]);
  });

  it("keeps state and semantic controllers synchronous and capability-free", () => {
    const semanticFiles = sourceFiles.filter((path) =>
      /-(?:state|controller)\.ts$/.test(path) &&
      !basename(path).startsWith("use-")
    );
    expect(semanticFiles.flatMap((path) => [
      ...syntaxViolations(
        path,
        (node) => ts.isAwaitExpression(node) || hasAsyncModifier(node),
        "owns asynchronous execution"
      ),
      ...localImports(path)
        .filter(({ target }) =>
          target.includes(`${sep}coordinators${sep}`) ||
          /\/(?:browser-)?[^/]+-ports$/.test(normalize(target))
        )
        .map(({ source }) => `${display(path)} imports effect capability ${source}`),
      ...moduleImports(path)
        .filter((source) => source === "react")
        .map((source) => `${display(path)} imports effect capability ${source}`),
      ...syntaxViolations(path, isDirectBrowserEffect, "uses a browser effect directly"),
      ...executionRunnerImportViolations(path)
    ])).toEqual([]);
  });

  it("keeps presentation modules outside workspace execution ownership", () => {
    const presentations = sourceFiles.filter((path) =>
      path.endsWith(".tsx") && basename(path) !== "Workspace.tsx"
    );
    expect(presentations.flatMap((path) => localImports(path)
      .filter(({ target }) =>
        target.includes(`${sep}coordinators${sep}`) ||
        /\/(?:browser-)?[^/]+-ports$/.test(normalize(target)) ||
        /\/(?:use-)?[^/]+-controller$/.test(normalize(target)) ||
        /\/signed-request-(?:preparation|runtime)$/.test(normalize(target))
      )
      .map(({ source }) => `${display(path)} imports execution owner ${source}`)
      .concat(executionRunnerImportViolations(path))
    )).toEqual([]);
  });

  it("keeps the workspace composition shell free of asynchronous commands", () => {
    const shell = join(WORKSPACE_ROOT, "Workspace.tsx");
    expect([
      ...syntaxViolations(
        shell,
        (node) => ts.isAwaitExpression(node) || hasAsyncModifier(node),
        "owns asynchronous execution"
      ),
      ...syntaxViolations(shell, isDirectBrowserEffect, "uses a browser effect directly"),
      ...executionRunnerImportViolations(shell)
    ]).toEqual([]);
  });

  it("does not import another feature's lifecycle implementation", () => {
    expect(sourceFiles.flatMap((path) => localImports(path)
      .filter(({ target }) => isOtherFeature(path, target))
      .filter(({ target }) =>
        target.includes(`${sep}coordinators${sep}`) ||
        /-(?:admission|controller|runtime|state|workflow)$/.test(normalize(target))
      )
      .map(({ source }) => `${display(path)} imports another feature's internal ${source}`)
    )).toEqual([]);
  });

  it("has no feature modules whose only purpose is re-exporting another module", () => {
    const veneers = sourceFiles.filter((path) =>
      path.endsWith(".ts")
    ).filter((path) => {
      const statements = tree(path).statements;
      return statements.length > 0 && statements.every(ts.isExportDeclaration);
    });
    expect(veneers.map(display)).toEqual([]);
  });

  it("keeps the production feature import graph acyclic", () => {
    const sourceSet = new Set(sourceFiles.map(withoutExtension));
    const graph = new Map(sourceFiles.map((path) => [
      withoutExtension(path),
      runtimeLocalImports(path)
        .map(({ target }) => withoutExtension(target))
        .filter((target) => sourceSet.has(target))
    ]));
    expect(importCycles(graph)).toEqual([]);
  });

  it("recognizes direct network and browser effects in their common forms", () => {
    const sample = parseSource("sample.ts", `
      fetch(url);
      window.fetch(url);
      globalThis.fetch(url);
      window.localStorage.getItem(key);
      globalThis.crypto.randomUUID();
      setTimeout(task, 0);
    `);
    expect(countMatches(sample, isDirectFetchCall)).toBe(3);
    expect(countMatches(sample, isDirectBrowserEffect)).toBe(5);
  });

  it("recognizes aliased runtime runner imports but ignores type-only ports", () => {
    const sample = parseSource("sample.ts", `
      import { runJobRead as execute } from "../../api/job-read";
      import { executeSignedJsonFetch as send } from "../../api/signed-fetch-transport";
      import type { runJobList } from "../../api/job-list";
    `);
    expect(executionRunnerImports(sample)).toEqual([
      "runJobRead",
      "executeSignedJsonFetch"
    ]);
  });

  it("recognizes browser authorities across property, call, and constructor forms", () => {
    const sample = parseSource("sample.ts", `
      document.addEventListener("change", listener);
      navigator.clipboard.writeText(value);
      window.open(url);
      indexedDB.open(name);
      new FileReader();
    `);
    expect(countMatches(sample, isDirectBrowserEffect)).toBe(5);
  });
});

function localImports(path: string): ImportEdge[] {
  const edges: ImportEdge[] = [];
  for (const source of moduleImports(path)) {
    if (!source.startsWith(".")) continue;
    edges.push({ source, target: resolveImport(path, source) });
  }
  return edges;
}

function runtimeLocalImports(path: string): ImportEdge[] {
  const edges: ImportEdge[] = [];
  for (const statement of tree(path).statements) {
    if (!ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !statement.moduleSpecifier.text.startsWith(".") ||
      !importHasRuntimeBinding(statement)) continue;
    const source = statement.moduleSpecifier.text;
    edges.push({ source, target: resolveImport(path, source) });
  }
  return edges;
}

function moduleImports(path: string): string[] {
  return tree(path).statements.flatMap((statement) =>
    ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)
      ? [statement.moduleSpecifier.text]
      : []
  );
}

function importHasRuntimeBinding(statement: ts.ImportDeclaration): boolean {
  const clause = statement.importClause;
  if (clause === undefined) return true;
  if (clause.isTypeOnly) return false;
  if (clause.name !== undefined) return true;
  const bindings = clause.namedBindings;
  if (bindings === undefined || ts.isNamespaceImport(bindings)) return true;
  return bindings.elements.some((element) => !element.isTypeOnly);
}

function executionRunnerImportViolations(path: string): string[] {
  return executionRunnerImports(tree(path)).map((name) =>
    `${display(path)} imports API execution capability ${name}`
  );
}

function executionRunnerImports(source: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      !/\/api\//.test(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (clause === undefined || clause.isTypeOnly) continue;
    if (clause.namedBindings !== undefined && ts.isNamespaceImport(clause.namedBindings)) {
      names.push(`${clause.namedBindings.name.text}.*`);
      continue;
    }
    if (clause.namedBindings === undefined || !ts.isNamedImports(clause.namedBindings)) continue;
    for (const element of clause.namedBindings.elements) {
      const imported = element.propertyName?.text ?? element.name.text;
      if (!element.isTypeOnly && /^(?:run[A-Z]|executeSigned)/.test(imported)) {
        names.push(imported);
      }
    }
  }
  return names;
}

function resolveImport(from: string, source: string): string {
  const unresolved = resolve(dirname(from), source.split(/[?#]/, 1)[0] ?? source);
  for (const candidate of [
    unresolved,
    `${unresolved}.ts`,
    `${unresolved}.tsx`,
    join(unresolved, "index.ts"),
    join(unresolved, "index.tsx")
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return unresolved;
}

function syntaxViolations(
  path: string,
  matches: (node: ts.Node) => boolean,
  message: string
): string[] {
  const source = tree(path);
  const violations: string[] = [];
  function visit(node: ts.Node): void {
    if (matches(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      violations.push(`${display(path)}:${line} ${message}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return violations;
}

function hasAsyncModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) &&
    ts.getModifiers(node)?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword) === true;
}

function isDirectFetchCall(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) return false;
  if (ts.isIdentifier(node.expression)) return node.expression.text === "fetch";
  return ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "fetch" &&
    isGlobalObject(node.expression.expression);
}

function isDirectBrowserEffect(node: ts.Node): boolean {
  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    return ["setInterval", "setTimeout", "queueMicrotask", "requestAnimationFrame"]
      .includes(node.expression.text);
  }
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
    return ["FileReader", "Worker", "WebSocket", "XMLHttpRequest"]
      .includes(node.expression.text);
  }
  return ts.isPropertyAccessExpression(node) && (
    isGlobalObject(node.expression) ||
    ts.isIdentifier(node.expression) &&
      ["crypto", "document", "indexedDB", "localStorage", "navigator", "sessionStorage"]
        .includes(node.expression.text)
  );
}

function isGlobalObject(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && ["globalThis", "window"].includes(node.text);
}

function countMatches(source: ts.SourceFile, matches: (node: ts.Node) => boolean): number {
  let count = 0;
  function visit(node: ts.Node): void {
    if (matches(node)) count += 1;
    ts.forEachChild(node, visit);
  }
  visit(source);
  return count;
}

function isOtherFeature(from: string, target: string): boolean {
  const fromFeature = relative(FEATURES_ROOT, from).split(sep)[0];
  const targetRelative = relative(FEATURES_ROOT, target);
  if (targetRelative.startsWith(`..${sep}`)) return false;
  return targetRelative.split(sep)[0] !== fromFeature;
}

function importCycles(graph: ReadonlyMap<string, readonly string[]>): string[] {
  const complete = new Set<string>();
  const active: string[] = [];
  const cycles = new Set<string>();
  function visit(path: string): void {
    if (complete.has(path)) return;
    const index = active.indexOf(path);
    if (index >= 0) {
      cycles.add([...active.slice(index), path].map(display).join(" -> "));
      return;
    }
    active.push(path);
    for (const dependency of graph.get(path) ?? []) visit(dependency);
    active.pop();
    complete.add(path);
  }
  for (const path of graph.keys()) visit(path);
  return [...cycles].sort();
}

function tree(path: string): ts.SourceFile {
  return parseSource(path, readFileSync(path, "utf8"));
}

function parseSource(path: string, source: string): ts.SourceFile {
  return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function isSourceFile(path: string): boolean {
  return /\.tsx?$/.test(path) && !path.endsWith(".d.ts");
}

function withoutExtension(path: string): string {
  return extname(path) === ".ts" || extname(path) === ".tsx"
    ? path.slice(0, -extname(path).length)
    : path;
}

function normalize(path: string): string {
  return path.split(sep).join("/").replace(/\.(?:ts|tsx)$/, "");
}

function display(path: string): string {
  return relative(SOURCE_ROOT, path).split(sep).join("/");
}
