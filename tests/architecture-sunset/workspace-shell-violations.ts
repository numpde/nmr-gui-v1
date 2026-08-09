import { basename, sep } from "node:path";
import * as ts from "typescript";

import {
  COORDINATOR_ROOT,
  NMR_WORKSPACE,
  allCallOwnership,
  callOwnershipFromSource,
  inspector,
  runnerInventory,
  type OwnedCall
} from "./workspace-architecture-support";

export type WorkspaceShellRule =
  | "api-request-builder"
  | "api-runner"
  | "async-function"
  | "await-expression"
  | "browser-capability"
  | "command-signing"
  | "command-transport"
  | "credential-persistence"
  | "developer-evidence"
  | "effect-controller-mutation"
  | "selected-job-consequence"
  | "shell-controller-mutation"
  | "try-lifecycle";

export type WorkspaceShellViolation = Readonly<{
  entryPoint: string;
  line: number;
  message: string;
  rule: WorkspaceShellRule;
}>;

type ImportBinding = Readonly<{
  importedName: string;
  module: string;
  typeOnly: boolean;
}>;

type EntryPoint = Readonly<{
  key: number;
  label: string;
}>;

type ShellInspection = Readonly<{
  calls: readonly OwnedCall[];
  coordinatorModules: ReadonlySet<string>;
  runnerNames: ReadonlySet<string>;
  source: ts.SourceFile;
}>;

const controllerQueries: Readonly<Record<string, ReadonlySet<string>>> =
  Object.freeze({
    useAnalysisKindController: new Set(["read", "selectionTarget"]),
    useAnalysisProviderController: new Set(["itemsForScope", "read"]),
    useCredentialSessionController: new Set([
      "importIsOpen",
      "read",
      "requestScope"
    ]),
    useJobCancellationController: new Set([
      "canPrepare",
      "currentObservation",
      "read",
      "retryBlock",
      "target"
    ]),
    useJobCreateController: new Set(["read", "retryDecision"]),
    useJobDescriptionUpdateController: new Set(["read"]),
    useJobDirectoryController: new Set(["read"]),
    useJobProviderSelectionController: new Set(["read"]),
    useProjectDirectoryController: new Set(["read"])
  });

const manualControllerCommands = new Set([
  "selectDiscoveredProjectRef|useProjectDirectoryController|selectRef",
  "selectRetainedJobRef|useJobDirectoryController|selectFromListRef"
]);

const signedRequestOwners = new Set(["useSignedRequestRuntime"]);
const signingOwners = new Set(["createSignedRequestPreparer"]);
const effectNames = new Set(["useEffect", "useLayoutEffect"]);
const browserOwners = new Set([
  "document",
  "localStorage",
  "navigator",
  "sessionStorage",
  "window"
]);

function importBindings(source: ts.SourceFile): ReadonlyMap<string, ImportBinding> {
  const bindings = new Map<string, ImportBinding>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier)
    ) continue;
    const clause = statement.importClause;
    if (clause === undefined) continue;
    const module = statement.moduleSpecifier.text;
    if (clause.name !== undefined) {
      bindings.set(clause.name.text, {
        importedName: "default",
        module,
        typeOnly: clause.isTypeOnly
      });
    }
    const named = clause.namedBindings;
    if (named === undefined || ts.isNamespaceImport(named)) continue;
    for (const element of named.elements) {
      bindings.set(element.name.text, {
        importedName: element.propertyName?.text ?? element.name.text,
        module,
        typeOnly: clause.isTypeOnly || element.isTypeOnly
      });
    }
  }
  return bindings;
}

function functionLike(node: ts.Node): node is ts.FunctionLikeDeclaration {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isMethodDeclaration(node)
  );
}

function nearestFunction(node: ts.Node): ts.FunctionLikeDeclaration | null {
  for (let current: ts.Node | undefined = node; current !== undefined;
       current = current.parent) {
    if (functionLike(current)) return current;
  }
  return null;
}

function unwrapExpression(node: ts.Node): ts.Node {
  let current = node;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function propertyName(node: ts.Node | undefined): string | null {
  return node !== undefined &&
      (ts.isIdentifier(node) || ts.isStringLiteral(node))
    ? node.text
    : null;
}

function assignedRoot(node: ts.Node): string | null {
  for (let current: ts.Node | undefined = node; current !== undefined;
       current = current.parent) {
    if (ts.isVariableDeclaration(current) && ts.isIdentifier(current.name)) {
      return current.name.text;
    }
    if (ts.isJsxAttribute(current)) {
      const attribute = propertyName(current.name);
      const opening = current.parent.parent;
      if (attribute !== null && ts.isJsxOpeningLikeElement(opening)) {
        return `${opening.tagName.getText()}.${attribute}`;
      }
    }
    if (functionLike(current) && current !== node) return null;
  }
  return null;
}

function propertyEntryPoint(
  functionNode: ts.FunctionLikeDeclaration,
  source: ts.SourceFile
): EntryPoint | null {
  const parts: string[] = [];
  let current: ts.Node = functionNode;
  for (;;) {
    const parent = current.parent;
    if (parent === undefined) break;
    if (
      (ts.isParenthesizedExpression(parent) ||
        ts.isAsExpression(parent) ||
        ts.isTypeAssertionExpression(parent) ||
        ts.isNonNullExpression(parent)) &&
      parent.expression === current
    ) {
      current = parent;
      continue;
    }
    if (ts.isPropertyAssignment(parent) && parent.initializer === current) {
      const name = propertyName(parent.name);
      if (name !== null) parts.unshift(name);
      current = parent.parent;
      continue;
    }
    if (ts.isObjectLiteralExpression(parent)) {
      current = parent;
      continue;
    }
    if (ts.isSatisfiesExpression(parent) && parent.expression === current) {
      current = parent;
      continue;
    }
    break;
  }
  const root = assignedRoot(current);
  if (root === null || parts.length === 0) return null;
  return {
    key: functionNode.getStart(source),
    label: [root, ...parts].join(".")
  };
}

function callByNode(calls: readonly OwnedCall[]): ReadonlyMap<ts.CallExpression, OwnedCall> {
  return new Map(calls.map((call) => [call.node, call]));
}

function enclosingEffect(
  node: ts.Node,
  calls: ReadonlyMap<ts.CallExpression, OwnedCall>
): OwnedCall | null {
  for (let current: ts.Node | undefined = node.parent; current !== undefined;
       current = current.parent) {
    if (ts.isCallExpression(current)) {
      const call = calls.get(current);
      if (call !== undefined && effectNames.has(call.name)) return call;
    }
  }
  return null;
}

function entryPoint(
  node: ts.Node,
  source: ts.SourceFile,
  calls: ReadonlyMap<ts.CallExpression, OwnedCall>
): EntryPoint {
  const effect = enclosingEffect(node, calls);
  if (effect !== null) {
    return { key: effect.node.getStart(source), label: `${effect.name}@${effect.line}` };
  }
  const functionNode = nearestFunction(node);
  if (functionNode !== null) {
    if (ts.isFunctionDeclaration(functionNode) && functionNode.name !== undefined) {
      return {
        key: functionNode.getStart(source),
        label: functionNode.name.text
      };
    }
    if (
      (ts.isArrowFunction(functionNode) || ts.isFunctionExpression(functionNode)) &&
      ts.isVariableDeclaration(functionNode.parent) &&
      ts.isIdentifier(functionNode.parent.name)
    ) {
      return {
        key: functionNode.getStart(source),
        label: functionNode.parent.name.text
      };
    }
    const property = propertyEntryPoint(functionNode, source);
    if (property !== null) return property;
    return {
      key: functionNode.getStart(source),
      label: `callback@${source.getLineAndCharacterOfPosition(
        functionNode.getStart(source)
      ).line + 1}`
    };
  }
  return { key: -1, label: "module" };
}

function typeReferenceName(type: ts.TypeNode): string | null {
  return ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)
    ? type.typeName.text
    : null;
}

function coordinatorFactoryCall(
  functionNode: ts.FunctionLikeDeclaration
): Readonly<{ call: ts.CallExpression; portsType: string }> | null {
  let current: ts.Node = functionNode;
  for (;;) {
    const parent = current.parent;
    if (parent === undefined) return null;
    if (
      (ts.isParenthesizedExpression(parent) ||
        ts.isAsExpression(parent) ||
        ts.isTypeAssertionExpression(parent) ||
        ts.isNonNullExpression(parent)) &&
      parent.expression === current
    ) {
      current = parent;
      continue;
    }
    if (ts.isPropertyAssignment(parent) && parent.initializer === current) {
      current = parent.parent;
      continue;
    }
    if (ts.isObjectLiteralExpression(parent)) {
      current = parent;
      continue;
    }
    if (ts.isSatisfiesExpression(parent) && parent.expression === current) {
      const portsType = typeReferenceName(parent.type);
      if (portsType === null) return null;
      const call = parent.parent;
      return ts.isCallExpression(call) && call.arguments.includes(parent)
        ? { call, portsType }
        : null;
    }
    return null;
  }
}

function directIdentifier(expression: ts.Expression): string | null {
  const unwrapped = unwrapExpression(expression);
  return ts.isIdentifier(unwrapped) ? unwrapped.text : null;
}

function governedAuthorityCall(call: OwnedCall): boolean {
  const owner = call.ownerExpression;
  return owner !== null &&
    (signedRequestOwners.has(owner) ||
      signingOwners.has(owner) ||
      /^use[A-Z].*Controller$/.test(owner));
}

function isDirectCapabilityCall(
  functionNode: ts.FunctionLikeDeclaration,
  call: ts.CallExpression
): boolean {
  const body = functionNode.body;
  if (body === undefined) return false;
  if (!ts.isBlock(body)) return unwrapExpression(body) === call;
  if (body.statements.length !== 1) return false;
  const statement = body.statements[0];
  if (statement === undefined) return false;
  if (ts.isExpressionStatement(statement)) {
    return unwrapExpression(statement.expression) === call;
  }
  return ts.isReturnStatement(statement) &&
    statement.expression !== undefined &&
    unwrapExpression(statement.expression) === call;
}

function isCoordinatorAdapter(
  call: OwnedCall,
  inspection: ShellInspection,
  bindings: ReadonlyMap<string, ImportBinding>
): boolean {
  const functionNode = nearestFunction(call.node);
  if (functionNode === null) return false;
  const factory = coordinatorFactoryCall(functionNode);
  if (factory === null) return false;
  const factoryLocal = directIdentifier(factory.call.expression);
  if (factoryLocal === null) return false;
  const factoryBinding = bindings.get(factoryLocal);
  const portsBinding = bindings.get(factory.portsType);
  if (
    factoryBinding === undefined ||
    portsBinding === undefined ||
    factoryBinding.typeOnly ||
    !portsBinding.typeOnly ||
    factoryBinding.module !== portsBinding.module ||
    !inspection.coordinatorModules.has(factoryBinding.module)
  ) return false;
  const factoryMatch = /^create(.+Coordinator)$/.exec(
    factoryBinding.importedName
  );
  const portsMatch = /^(.+Coordinator)Ports$/.exec(portsBinding.importedName);
  if (factoryMatch?.[1] !== portsMatch?.[1]) return false;
  const governedCalls = inspection.calls.filter(
    (candidate) =>
      nearestFunction(candidate.node) === functionNode &&
      governedAuthorityCall(candidate)
  );
  // TypeScript owns excess-property and callable-signature proof for the
  // `satisfies ...Ports` object. This rule proves the separate architectural
  // fact: the closure grants one direct capability to that exact coordinator.
  return governedCalls.length === 1 &&
    governedCalls[0] === call &&
    isDirectCapabilityCall(functionNode, call.node);
}

function effectCleanup(
  call: OwnedCall,
  calls: ReadonlyMap<ts.CallExpression, OwnedCall>
): boolean {
  const effect = enclosingEffect(call.node, calls);
  if (effect === null) return false;
  const dependencies = effect.node.arguments[1];
  const unwrappedDependencies = dependencies === undefined
    ? undefined
    : unwrapExpression(dependencies);
  if (
    unwrappedDependencies === undefined ||
    !ts.isArrayLiteralExpression(unwrappedDependencies) ||
    unwrappedDependencies.elements.length !== 0
  ) return false;
  const cleanup = nearestFunction(call.node);
  const effectCallback = effect.node.arguments[0];
  if (cleanup === null || cleanup === effectCallback) return false;
  const parent = cleanup.parent;
  if (ts.isReturnStatement(parent) && unwrapExpression(parent.expression ?? cleanup) === cleanup) {
    return true;
  }
  return effectCallback !== undefined &&
    functionLike(effectCallback) &&
    unwrapExpression(effectCallback.body) === cleanup;
}

function controllerQuery(call: OwnedCall): boolean {
  const owner = call.ownerExpression;
  if (owner === null) return false;
  return controllerQueries[owner]?.has(call.name) ?? false;
}

function controllerCall(call: OwnedCall): boolean {
  const owner = call.ownerExpression;
  return owner !== null &&
    (owner in controllerQueries || /^use[A-Z].*Controller$/.test(owner));
}

function browserReference(node: ts.Node): node is ts.Identifier {
  if (!ts.isIdentifier(node) || !browserOwners.has(node.text)) return false;
  const parent = node.parent;
  if (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node) ||
    (ts.isMethodDeclaration(parent) && parent.name === node) ||
    (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) ||
    ((ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent)) && parent.name === node)
  ) return false;
  return true;
}

function manualControllerCommand(call: OwnedCall, entry: EntryPoint): boolean {
  const owner = call.ownerExpression;
  return owner !== null && manualControllerCommands.has(
    `${entry.label}|${owner}|${call.name}`
  );
}

function addViolation(
  violations: Map<string, WorkspaceShellViolation>,
  inspection: ShellInspection,
  calls: ReadonlyMap<ts.CallExpression, OwnedCall>,
  node: ts.Node,
  rule: WorkspaceShellRule,
  message: string
): void {
  const entry = entryPoint(node, inspection.source, calls);
  const line = inspection.source.getLineAndCharacterOfPosition(
    node.getStart(inspection.source)
  ).line + 1;
  const key = `${rule}|${entry.key}`;
  const previous = violations.get(key);
  if (previous === undefined || line < previous.line) {
    violations.set(key, Object.freeze({
      entryPoint: entry.label,
      line,
      message,
      rule
    }));
  }
}

function inspectShell(inspection: ShellInspection): readonly WorkspaceShellViolation[] {
  const violations = new Map<string, WorkspaceShellViolation>();
  const calls = callByNode(inspection.calls);
  const bindings = importBindings(inspection.source);
  const visit = (node: ts.Node): void => {
    if (ts.isAwaitExpression(node)) {
      addViolation(violations, inspection, calls, node, "await-expression", "contains await");
    }
    if (
      functionLike(node) &&
      (ts.getModifiers(node)?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword
      ) ?? false)
    ) {
      addViolation(violations, inspection, calls, node, "async-function", "contains an async function");
    }
    if (ts.isTryStatement(node)) {
      addViolation(violations, inspection, calls, node, "try-lifecycle", "owns a try/catch lifecycle");
    }
    if (
      ts.isIdentifier(node) &&
      (node.text === "FileReader" || node.text === "BeforeUnloadEvent")
    ) {
      addViolation(violations, inspection, calls, node, "browser-capability", `owns ${node.text}`);
    }
    if (ts.isStringLiteral(node) && node.text === "beforeunload") {
      addViolation(violations, inspection, calls, node, "browser-capability", "owns beforeunload");
    }
    if (browserReference(node)) {
      addViolation(
        violations,
        inspection,
        calls,
        node,
        "browser-capability",
        `references browser capability ${node.text}`
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(inspection.source);

  for (const call of inspection.calls) {
    if (inspection.runnerNames.has(call.name)) {
      addViolation(violations, inspection, calls, call.node, "api-runner", `calls API runner ${call.name}`);
      continue;
    }
    if (/^build[A-Z].*(?:Url|Body)$/.test(call.name)) {
      addViolation(violations, inspection, calls, call.node, "api-request-builder", `constructs an API request via ${call.name}`);
      continue;
    }
    if (
      call.name === "developerRequestSnapshot" ||
      call.name === "freezeDeveloperSnapshot" ||
      /^developerSnapshot/.test(call.name)
    ) {
      addViolation(violations, inspection, calls, call.node, "developer-evidence", `constructs developer evidence via ${call.name}`);
      continue;
    }
    if (call.name === "planSelectedJobChange") {
      addViolation(violations, inspection, calls, call.node, "selected-job-consequence", "owns selected-Job consequence planning");
      continue;
    }
    const owner = call.ownerExpression;
    if (owner !== null && signedRequestOwners.has(owner)) {
      if (
        isCoordinatorAdapter(call, inspection, bindings) ||
        (call.name === "cancelAll" && effectCleanup(call, calls))
      ) continue;
      addViolation(violations, inspection, calls, call.node, "command-transport", `invokes ${owner}.${call.name} outside an owner-bound adapter`);
      continue;
    }
    if (owner !== null && signingOwners.has(owner)) {
      if (isCoordinatorAdapter(call, inspection, bindings)) continue;
      addViolation(violations, inspection, calls, call.node, "command-signing", `invokes ${owner}.${call.name} outside an owner-bound adapter`);
      continue;
    }
    if (owner === "useCredentialPersistence") {
      addViolation(violations, inspection, calls, call.node, "credential-persistence", `invokes ${owner}.${call.name} from the shell`);
      continue;
    }
    if (controllerCall(call) && !controllerQuery(call)) {
      const entry = entryPoint(call.node, inspection.source, calls);
      if (
        isCoordinatorAdapter(call, inspection, bindings) ||
        manualControllerCommand(call, entry)
      ) continue;
      addViolation(
        violations,
        inspection,
        calls,
        call.node,
        enclosingEffect(call.node, calls) === null
          ? "shell-controller-mutation"
          : "effect-controller-mutation",
        `invokes ${owner}.${call.name}`
      );
    }
  }

  return Object.freeze(
    [...violations.values()].sort(
      (left, right) => left.line - right.line || left.rule.localeCompare(right.rule)
    )
  );
}

export function workspaceShellViolationsFromSource(
  source: ts.SourceFile,
  options: Readonly<{
    resolvedCoordinatorModules?: readonly string[];
    runnerNames?: readonly string[];
  }> = {}
): readonly WorkspaceShellViolation[] {
  // Synthetic fixtures have no repository resolver. Callers explicitly model
  // the coordinator imports that the live path resolves and TypeScript checks.
  return inspectShell({
    calls: callOwnershipFromSource(source),
    coordinatorModules: new Set(options.resolvedCoordinatorModules ?? []),
    runnerNames: new Set(options.runnerNames ?? []),
    source
  });
}

export function workspaceShellViolations(
  file: string = NMR_WORKSPACE
): readonly WorkspaceShellViolation[] {
  const coordinatorModules = inspector.imports(file)
    .filter(
      (record) =>
        record.resolved !== null &&
        record.resolved.startsWith(`${COORDINATOR_ROOT}${sep}`) &&
        record.resolved.endsWith("-coordinator.ts")
    )
    .map((record) => record.source);
  return inspectShell({
    calls: allCallOwnership([file]),
    coordinatorModules: new Set(coordinatorModules),
    runnerNames: new Set(runnerInventory()),
    source: inspector.tree(file)
  });
}

export function formatWorkspaceShellViolation(
  violation: WorkspaceShellViolation,
  file: string = NMR_WORKSPACE
): string {
  return `${basename(file)}:${violation.line} [${violation.rule}] ${
    violation.entryPoint
  } ${violation.message}`;
}
