// Shared ownership queries for strict workspace architecture checks.

import { existsSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import * as ts from "typescript";

import {
  allFiles,
  createTypeScriptInspector,
  declaredTypeMemberNames,
  isAsyncFunction,
  isTypeScriptSource,
  type ImportRecord,
  type TypeScriptInspector
} from "./inspection";

export { isAsyncFunction };

export const APP_ROOT = process.cwd();
export const APP_SOURCE_ROOT = resolve(APP_ROOT, "src");
export const WORKSPACE_ROOT = resolve(APP_SOURCE_ROOT, "features/workspace");
export const APP = join(APP_SOURCE_ROOT, "App.tsx");
export const PANEL_BOOTSTRAP = join(APP_SOURCE_ROOT, "bootstrap.tsx");
export const COLUMN_BOOTSTRAP = join(APP_SOURCE_ROOT, "column-bootstrap.tsx");
export const WORKSPACE = join(WORKSPACE_ROOT, "Workspace.tsx");
export const PANEL_WORKSPACE = join(
  WORKSPACE_ROOT,
  "PanelWorkspace.tsx"
);
export const JOB_PANEL_BINDINGS = join(
  WORKSPACE_ROOT,
  "job-panel-bindings.ts"
);
export const WORKSPACE_VIEW = join(WORKSPACE_ROOT, "workspace-view.ts");
export const COLUMN_WORKSPACE = join(WORKSPACE_ROOT, "ColumnWorkspace.tsx");
export const BROWSER_WORKSPACE_PORTS = join(
  WORKSPACE_ROOT,
  "browser-workspace-ports.ts"
);
export const WORKSPACE_PORTS = join(WORKSPACE_ROOT, "workspace-ports.ts");
export const REQUEST_LIFETIME = join(WORKSPACE_ROOT, "request-lifetime.ts");
export const CONTEXT_TRANSITION = join(
  WORKSPACE_ROOT,
  "workspace-context-transition.ts"
);
export const CONTEXT_TRANSITION_EXECUTOR = join(
  WORKSPACE_ROOT,
  "workspace-context-transition-executor.ts"
);
export const CREDENTIAL_IMPORT_RUNTIME = join(
  WORKSPACE_ROOT,
  "credential-import-runtime.ts"
);
export const TAB_LOCAL_RECOVERY_GUARD = join(
  WORKSPACE_ROOT,
  "use-tab-local-recovery-guard.ts"
);
export const COORDINATOR_ROOT = join(WORKSPACE_ROOT, "coordinators");

export const inspector = createTypeScriptInspector(WORKSPACE_ROOT);
export const appInspector = createTypeScriptInspector(APP_SOURCE_ROOT);
export const workspaceFiles = allFiles(WORKSPACE_ROOT).filter(isTypeScriptSource);
export const appFiles = allFiles(APP_SOURCE_ROOT).filter((path) =>
  isTypeScriptSource(path) && !path.startsWith(`${join(APP_SOURCE_ROOT, "generated/nmr-api")}${sep}`)
);

export type OwnedCall = Readonly<{
  line: number;
  name: string;
  node: ts.CallExpression;
  owner: string;
  ownerExpression: string | null;
  directSemanticControllerOperation: boolean;
  semanticController: boolean;
}>;

type CallAuthority =
  | "controller-hook-factory"
  | "controller-hook-module"
  | "controller-hook-result"
  | "semantic-controller"
  | "semantic-controller-derived"
  | "semantic-controller-operation"
  | null;

type CallAlias = Readonly<{
  authority: CallAuthority;
  name: string;
  ownerExpression: string | null;
}>;

function callAlias(
  name: string,
  ownerExpression: string | null,
  authority: CallAuthority = null
): CallAlias {
  return { authority, name, ownerExpression };
}

export function relativeWorkspace(path: string): string {
  return inspector.relative(path);
}

export function exists(path: string): boolean {
  return existsSync(path);
}

function canonicalOwnerExpression(
  expression: ts.Expression,
  aliases: ReadonlyMap<string, CallAlias>,
  source: ts.SourceFile
): string {
  if (ts.isIdentifier(expression)) {
    const alias = aliases.get(expression.text);
    return alias?.ownerExpression ?? alias?.name ?? expression.text;
  }
  return expression.getText(source);
}

function expressionAlias(
  expression: ts.Expression,
  aliases: ReadonlyMap<string, CallAlias>,
  source: ts.SourceFile
): CallAlias | null {
  if (ts.isIdentifier(expression)) {
    return aliases.get(expression.text) ?? callAlias(expression.text, null);
  }
  if (ts.isPropertyAccessExpression(expression)) {
    return memberAlias(
      expression.name.text,
      expression.expression,
      aliases,
      source
    );
  }
  if (
    ts.isElementAccessExpression(expression) &&
    expression.argumentExpression !== undefined &&
    ts.isStringLiteral(expression.argumentExpression)
  ) {
    return memberAlias(
      expression.argumentExpression.text,
      expression.expression,
      aliases,
      source
    );
  }
  if (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isTypeAssertionExpression(expression) ||
    ts.isNonNullExpression(expression)
  ) {
    return expressionAlias(expression.expression, aliases, source);
  }
  if (ts.isCallExpression(expression)) {
    const invoked = expressionAlias(expression.expression, aliases, source);
    const firstArgument = expression.arguments[0];
    if (
      invoked?.name === "useMemo" &&
      firstArgument !== undefined &&
      (ts.isArrowFunction(firstArgument) || ts.isFunctionExpression(firstArgument)) &&
      ts.isCallExpression(firstArgument.body)
    ) {
      return expressionAlias(firstArgument.body, aliases, source);
    }
    if (invoked?.authority === "controller-hook-factory") {
      return callAlias(invoked.name, invoked.name, "controller-hook-result");
    }
    if (
      invoked !== null &&
      (invoked.name === "useSignedRequestRuntime" ||
        invoked.name === "useCredentialPersistence" ||
        invoked.name === "createSignedRequestPreparer" ||
        /^create[A-Z].*Coordinator$/.test(invoked.name))
    ) {
      return callAlias(invoked.name, null);
    }
  }
  return null;
}

function memberAlias(
  name: string,
  receiverExpression: ts.Expression,
  aliases: ReadonlyMap<string, CallAlias>,
  source: ts.SourceFile
): CallAlias {
  const receiver = expressionAlias(receiverExpression, aliases, source);
  return callAlias(
    name,
    receiver?.ownerExpression ?? receiver?.name ??
      canonicalOwnerExpression(receiverExpression, aliases, source),
    memberAuthority(receiver?.authority ?? null, name)
  );
}

function memberAuthority(
  receiver: CallAuthority,
  name: string
): CallAuthority {
  if (
    receiver === "controller-hook-module" &&
    /^use[A-Z].*Controller$/.test(name)
  ) return "controller-hook-factory";
  if (receiver === "controller-hook-result" && name === "controller") {
    return "semantic-controller";
  }
  if (receiver === "semantic-controller") {
    return "semantic-controller-operation";
  }
  if (
    receiver === "semantic-controller-operation" ||
    receiver === "semantic-controller-derived"
  ) return "semantic-controller-derived";
  return null;
}

function registerBindingAliases(
  name: ts.BindingName,
  sourceAlias: CallAlias | null,
  destructuredOwner: string | null,
  aliases: Map<string, CallAlias>
): void {
  if (ts.isIdentifier(name)) {
    if (sourceAlias !== null) aliases.set(name.text, sourceAlias);
    return;
  }
  for (const element of name.elements) {
    if (ts.isOmittedExpression(element)) continue;
    if (!ts.isIdentifier(element.name)) continue;
    const propertyName = element.propertyName;
    const selected = propertyName !== undefined &&
        (ts.isIdentifier(propertyName) || ts.isStringLiteral(propertyName))
      ? propertyName.text
      : element.name.text;
    aliases.set(
      element.name.text,
      callAlias(
        selected,
        destructuredOwner,
        memberAuthority(sourceAlias?.authority ?? null, selected)
      )
    );
  }
}

function clearBindingAliases(
  name: ts.BindingName,
  aliases: Map<string, CallAlias>
): void {
  if (ts.isIdentifier(name)) {
    aliases.delete(name.text);
    return;
  }
  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) {
      clearBindingAliases(element.name, aliases);
    }
  }
}

function createsAliasScope(node: ts.Node): boolean {
  return (
    ts.isBlock(node) ||
    ts.isModuleBlock(node) ||
    ts.isCaseBlock(node) ||
    ts.isCatchClause(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}

function collectSourceCallOwnership(
  owner: string,
  source: ts.SourceFile,
  imported: Map<string, CallAlias>,
  line: (node: ts.Node) => number
): OwnedCall[] {
  const calls: OwnedCall[] = [];
  const visit = (
    node: ts.Node,
    inheritedAliases: Map<string, CallAlias>
  ): void => {
    const aliases = node !== source && createsAliasScope(node)
      ? new Map(inheritedAliases)
      : inheritedAliases;
    if (ts.isVariableDeclaration(node)) {
      clearBindingAliases(node.name, aliases);
      if (node.initializer !== undefined) {
        const sourceAlias = expressionAlias(node.initializer, aliases, source);
        const destructuredOwner = sourceAlias === null
          ? node.initializer.getText(source)
          : sourceAlias.ownerExpression ?? sourceAlias.name;
        registerBindingAliases(
          node.name,
          sourceAlias,
          destructuredOwner,
          aliases
        );
      }
    } else if (ts.isParameter(node)) {
      clearBindingAliases(node.name, aliases);
      if (ts.isObjectBindingPattern(node.name)) {
        registerBindingAliases(node.name, null, null, aliases);
      }
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left)
    ) {
      const assigned = expressionAlias(node.right, aliases, source);
      if (assigned !== null) aliases.set(node.left.text, assigned);
    }
    if (ts.isCallExpression(node)) {
      const call = expressionAlias(node.expression, aliases, source);
      if (call !== null) {
        calls.push({
          line: line(node),
          name: call.name,
          node,
          owner,
          ownerExpression: call.ownerExpression,
          directSemanticControllerOperation:
            call.authority === "semantic-controller-operation",
          semanticController:
            call.authority === "semantic-controller-operation" ||
            call.authority === "semantic-controller-derived"
        });
      }
    }
    ts.forEachChild(node, (child) => visit(child, aliases));
  };
  visit(source, imported);
  return calls;
}

function sourceImportedAliases(source: ts.SourceFile): Map<string, CallAlias> {
  const aliases = new Map<string, CallAlias>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    ) continue;
    const clause = statement.importClause;
    if (clause === undefined || clause.isTypeOnly) continue;
    const controllerHookModule = isControllerHookImport(
      statement.moduleSpecifier.text
    );
    if (clause.name !== undefined) {
      aliases.set(clause.name.text, callAlias("default", null));
    }
    const bindings = clause.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamespaceImport(bindings)) {
      aliases.set(
        bindings.name.text,
        callAlias(
          "*",
          null,
          controllerHookModule ? "controller-hook-module" : null
        )
      );
      continue;
    }
    for (const element of bindings.elements) {
      if (!element.isTypeOnly) {
        const importedName = element.propertyName?.text ?? element.name.text;
        aliases.set(
          element.name.text,
          callAlias(
            importedName,
            null,
            controllerHookModule && /^use[A-Z].*Controller$/.test(importedName)
              ? "controller-hook-factory"
              : null
          )
        );
      }
    }
  }
  return aliases;
}

function importedCallAliases(records: readonly ImportRecord[]): Map<string, CallAlias> {
  const aliases = new Map<string, CallAlias>();
  for (const record of records) {
    const controllerHookModule = isControllerHookImport(record.source);
    for (const binding of record.bindings) {
      if (binding.typeOnly) continue;
      const authority = controllerHookModule
        ? binding.importedName === "*"
          ? "controller-hook-module"
          : /^use[A-Z].*Controller$/.test(binding.importedName)
            ? "controller-hook-factory"
            : null
        : null;
      aliases.set(
        binding.localName,
        callAlias(binding.importedName, null, authority)
      );
    }
  }
  return aliases;
}

export function callOwnershipFromSource(source: ts.SourceFile): OwnedCall[] {
  return collectSourceCallOwnership(
    source.fileName,
    source,
    sourceImportedAliases(source),
    (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
  );
}

function collectCallOwnership(files: readonly string[]): OwnedCall[] {
  return files.flatMap((file) => {
    const sourceInspector = file.startsWith(`${WORKSPACE_ROOT}${sep}`)
      ? inspector
      : appInspector;
    const source = sourceInspector.tree(file);
    const imported = importedCallAliases(sourceInspector.imports(file));
    return collectSourceCallOwnership(
      file,
      source,
      imported,
      (node) => sourceInspector.line(file, node)
    );
  });
}

let completeAppCallOwnershipCache: OwnedCall[] | undefined;

export function allCallOwnership(
  files: readonly string[] = appFiles
): OwnedCall[] {
  if (files === appFiles) {
    completeAppCallOwnershipCache ??= collectCallOwnership(appFiles);
    return completeAppCallOwnershipCache;
  }
  return collectCallOwnership(files);
}

export function callOwnership(
  names: ReadonlySet<string>,
  files: readonly string[] = appFiles
): OwnedCall[] {
  return allCallOwnership(files).filter((call) => names.has(call.name));
}

export function runtimeImportOwners(target: string): string[] {
  return appFiles
    .filter((file) =>
      appInspector
        .imports(file)
        .some((edge) => edge.runtime && edge.resolved === target)
    )
    .sort();
}

export function runnerInventory(): string[] {
  return declaredTypeMemberNames(
    inspector.tree(WORKSPACE_PORTS),
    "WorkspacePorts"
  )
    .filter((name) => /^run[A-Z]/.test(name))
    .sort();
}

export function importBase(source: string): string {
  return source.split("/").at(-1) ?? source;
}

export function isPanelComponentImport(source: string): boolean {
  return /^[A-Z][A-Za-z0-9]*Panel$/.test(importBase(source));
}

export function isControllerImport(source: string): boolean {
  return /-controller$/.test(importBase(source));
}

export function isControllerHookImport(source: string): boolean {
  return /^use-.*-controller$/.test(importBase(source));
}

export function isCoordinatorFile(path: string): boolean {
  return path.startsWith(`${COORDINATOR_ROOT}${sep}`) &&
    /-coordinator\.ts$/.test(path);
}

export function expectNoViolations(violations: readonly string[]): void {
  if (violations.length === 0) return;
  throw new Error([...violations].sort().join("\n"));
}

export function importViolation(
  owner: string,
  source: string,
  reason: string
): string {
  return `${relativeWorkspace(owner)} imports ${JSON.stringify(source)}: ${reason}`;
}

const browserGlobalNames = new Set([
  "BeforeUnloadEvent",
  "Document",
  "FileReader",
  "Navigator",
  "Storage",
  "Window",
  "document",
  "indexedDB",
  "localStorage",
  "navigator",
  "sessionStorage",
  "window"
]);
const browserGlobalObjects = new Set(["globalThis", "self", "window"]);

export type BrowserCapabilityReference = Readonly<{
  name: string;
  node: ts.Node;
}>;

export function browserCapabilityReferences(
  source: ts.SourceFile
): readonly BrowserCapabilityReference[] {
  const references: BrowserCapabilityReference[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && browserGlobalNames.has(node.text)) {
      const parent = node.parent;
      const globalObjectProperty =
        ts.isPropertyAccessExpression(parent) &&
        parent.name === node &&
        ts.isIdentifier(parent.expression) &&
        browserGlobalObjects.has(parent.expression.text);
      const isPropertyName =
        !globalObjectProperty &&
        ((ts.isPropertyAccessExpression(parent) && parent.name === node) ||
          ((ts.isPropertyAssignment(parent) ||
            ts.isPropertySignature(parent) ||
            ts.isMethodDeclaration(parent) ||
            ts.isPropertyDeclaration(parent)) &&
            parent.name === node));
      const isDeclaration =
        (ts.isVariableDeclaration(parent) && parent.name === node) ||
        (ts.isParameter(parent) && parent.name === node) ||
        (ts.isImportSpecifier(parent) &&
          (parent.name === node || parent.propertyName === node)) ||
        (ts.isBindingElement(parent) &&
          (parent.name === node || parent.propertyName === node));
      if (!isPropertyName && !isDeclaration) {
        references.push({ name: node.text, node });
      }
    }
    if (
      ts.isElementAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      browserGlobalObjects.has(node.expression.text) &&
      node.argumentExpression !== undefined &&
      ts.isStringLiteral(node.argumentExpression) &&
      browserGlobalNames.has(node.argumentExpression.text)
    ) {
      references.push({
        name: node.argumentExpression.text,
        node
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return references;
}

export function browserGlobalViolations(file: string): string[] {
  const violations: string[] = [];
  for (const reference of browserCapabilityReferences(inspector.tree(file))) {
    addNodeViolation(
      violations,
      file,
      reference.node,
      `uses browser capability ${reference.name}`
    );
  }
  return violations;
}

export function hasLocalPortsContract(source: ts.SourceFile): boolean {
  return source.statements.some((statement) =>
    (ts.isInterfaceDeclaration(statement) ||
      ts.isTypeAliasDeclaration(statement)) &&
    statement.name.text.endsWith("Ports")
  );
}

export function addNodeViolation(
  violations: string[],
  file: string,
  node: ts.Node,
  message: string,
  sourceInspector: TypeScriptInspector = inspector
): void {
  violations.push(
    `${sourceInspector.relative(file)}:${sourceInspector.line(file, node)} ${message}`
  );
}
