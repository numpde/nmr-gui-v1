import { basename, sep } from "node:path";
import * as ts from "typescript";

import {
  COORDINATOR_ROOT,
  NMR_WORKSPACE,
  allCallOwnership,
  browserCapabilityReferences,
  callOwnershipFromSource,
  inspector,
  isAsyncFunction,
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

type SemanticEntryPoint = Readonly<{
  nodeStart: number;
  label: string;
}>;

type WorkspaceShellInspection = Readonly<{
  calls: readonly OwnedCall[];
  coordinatorFactories: ReadonlySet<string>;
  runnerNames: ReadonlySet<string>;
  source: ts.SourceFile;
}>;

const shellProjectionQueries: Readonly<
  Partial<Record<string, ReadonlySet<string>>>
> = {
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
  };

const shellOwnedSelectionCommands = [
  {
    controller: "useProjectDirectoryController",
    entryPoint: "selectDiscoveredProjectRef",
    operation: "selectRef"
  },
  {
    controller: "useJobDirectoryController",
    entryPoint: "selectRetainedJobRef",
    operation: "selectFromListRef"
  }
] as const;

const signedRequestRuntimeOwner = "useSignedRequestRuntime";
const signedRequestPreparerOwner = "createSignedRequestPreparer";
const effectNames = new Set(["useEffect", "useLayoutEffect"]);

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
): SemanticEntryPoint | null {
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
    nodeStart: functionNode.getStart(source),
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
): SemanticEntryPoint {
  const effect = enclosingEffect(node, calls);
  if (effect !== null) {
    return {
      nodeStart: effect.node.getStart(source),
      label: `${effect.name}@${effect.line}`
    };
  }
  const functionNode = nearestFunction(node);
  if (functionNode !== null) {
    if (ts.isFunctionDeclaration(functionNode) && functionNode.name !== undefined) {
      return {
        nodeStart: functionNode.getStart(source),
        label: functionNode.name.text
      };
    }
    if (
      (ts.isArrowFunction(functionNode) || ts.isFunctionExpression(functionNode)) &&
      ts.isVariableDeclaration(functionNode.parent) &&
      ts.isIdentifier(functionNode.parent.name)
    ) {
      return {
        nodeStart: functionNode.getStart(source),
        label: functionNode.parent.name.text
      };
    }
    const property = propertyEntryPoint(functionNode, source);
    if (property !== null) return property;
    return {
      nodeStart: functionNode.getStart(source),
      label: `callback@${source.getLineAndCharacterOfPosition(
        functionNode.getStart(source)
      ).line + 1}`
    };
  }
  return { nodeStart: -1, label: "module" };
}

function enclosingCoordinatorFactoryCall(
  functionNode: ts.FunctionLikeDeclaration
): ts.CallExpression | null {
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
      const call = parent.parent;
      return ts.isCallExpression(call) && call.arguments.includes(parent)
        ? call
        : null;
    }
    return null;
  }
}

function directIdentifier(expression: ts.Expression): string | null {
  const unwrapped = unwrapExpression(expression);
  return ts.isIdentifier(unwrapped) ? unwrapped.text : null;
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

function isDirectCoordinatorCapability(
  call: OwnedCall,
  inspection: WorkspaceShellInspection
): boolean {
  const functionNode = nearestFunction(call.node);
  if (functionNode === null) return false;
  const factory = enclosingCoordinatorFactoryCall(functionNode);
  if (factory === null) return false;
  const factoryLocal = directIdentifier(factory.expression);
  if (
    factoryLocal === null ||
    !inspection.coordinatorFactories.has(factoryLocal)
  ) return false;
  const capabilityCalls = inspection.calls.filter(
    (candidate) =>
      nearestFunction(candidate.node) === functionNode
  );
  // TypeScript and the standard Ports check own property membership and the
  // exact factory contract. This rule owns only the effect boundary: one
  // resolved coordinator receives one direct capability call.
  return capabilityCalls.length === 1 &&
    capabilityCalls[0] === call &&
    isDirectCapabilityCall(functionNode, call.node);
}

function isUnmountCleanup(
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

function isShellProjectionQuery(call: OwnedCall): boolean {
  const owner = call.ownerExpression;
  if (owner === null) return false;
  return shellProjectionQueries[owner]?.has(call.name) ?? false;
}

function isControllerCall(call: OwnedCall): boolean {
  const owner = call.ownerExpression;
  return owner !== null &&
    (Object.hasOwn(shellProjectionQueries, owner) ||
      /^use[A-Z].*Controller$/.test(owner));
}

function isShellOwnedSelectionCommand(
  call: OwnedCall,
  entry: SemanticEntryPoint
): boolean {
  const owner = call.ownerExpression;
  return owner !== null && shellOwnedSelectionCommands.some(
    (command) =>
      command.entryPoint === entry.label &&
      command.controller === owner &&
      command.operation === call.name
  );
}

function addViolation(
  violations: Map<string, WorkspaceShellViolation>,
  inspection: WorkspaceShellInspection,
  calls: ReadonlyMap<ts.CallExpression, OwnedCall>,
  node: ts.Node,
  rule: WorkspaceShellRule,
  message: string
): void {
  const entry = entryPoint(node, inspection.source, calls);
  const line = inspection.source.getLineAndCharacterOfPosition(
    node.getStart(inspection.source)
  ).line + 1;
  const key = `${rule}|${entry.nodeStart}`;
  const previous = violations.get(key);
  if (previous === undefined || line < previous.line) {
    violations.set(key, {
      entryPoint: entry.label,
      line,
      message,
      rule
    });
  }
}

function classifyWorkspaceShellViolations(
  inspection: WorkspaceShellInspection
): readonly WorkspaceShellViolation[] {
  const violations = new Map<string, WorkspaceShellViolation>();
  const calls = callByNode(inspection.calls);
  const recordViolation = (
    node: ts.Node,
    rule: WorkspaceShellRule,
    message: string
  ): void => addViolation(
    violations,
    inspection,
    calls,
    node,
    rule,
    message
  );
  for (const reference of browserCapabilityReferences(inspection.source)) {
    recordViolation(
      reference.node,
      "browser-capability",
      `references browser capability ${reference.name}`
    );
  }
  const visit = (node: ts.Node): void => {
    if (ts.isAwaitExpression(node)) {
      recordViolation(node, "await-expression", "contains await");
    }
    if (isAsyncFunction(node)) {
      recordViolation(node, "async-function", "contains an async function");
    }
    if (ts.isTryStatement(node)) {
      recordViolation(node, "try-lifecycle", "owns a try/catch lifecycle");
    }
    if (ts.isStringLiteral(node) && node.text === "beforeunload") {
      recordViolation(node, "browser-capability", "owns beforeunload");
    }
    ts.forEachChild(node, visit);
  };
  visit(inspection.source);

  for (const call of inspection.calls) {
    if (inspection.runnerNames.has(call.name)) {
      recordViolation(call.node, "api-runner", `calls API runner ${call.name}`);
      continue;
    }
    if (/^build[A-Z].*(?:Url|Body)$/.test(call.name)) {
      recordViolation(
        call.node,
        "api-request-builder",
        `constructs an API request via ${call.name}`
      );
      continue;
    }
    if (
      call.name === "developerRequestSnapshot" ||
      call.name === "freezeDeveloperSnapshot" ||
      /^developerSnapshot/.test(call.name)
    ) {
      recordViolation(
        call.node,
        "developer-evidence",
        `constructs developer evidence via ${call.name}`
      );
      continue;
    }
    if (call.name === "planSelectedJobChange") {
      recordViolation(
        call.node,
        "selected-job-consequence",
        "owns selected-Job consequence planning"
      );
      continue;
    }
    const owner = call.ownerExpression;
    if (owner === signedRequestRuntimeOwner) {
      if (
        isDirectCoordinatorCapability(call, inspection) ||
        (call.name === "cancelAll" && isUnmountCleanup(call, calls))
      ) continue;
      recordViolation(
        call.node,
        "command-transport",
        `invokes ${owner}.${call.name} outside a direct coordinator capability`
      );
      continue;
    }
    if (owner === signedRequestPreparerOwner) {
      if (isDirectCoordinatorCapability(call, inspection)) continue;
      recordViolation(
        call.node,
        "command-signing",
        `invokes ${owner}.${call.name} outside a direct coordinator capability`
      );
      continue;
    }
    if (owner === "useCredentialPersistence") {
      recordViolation(
        call.node,
        "credential-persistence",
        `invokes ${owner}.${call.name} from the shell`
      );
      continue;
    }
    if (isControllerCall(call) && !isShellProjectionQuery(call)) {
      const entry = entryPoint(call.node, inspection.source, calls);
      if (
        isDirectCoordinatorCapability(call, inspection) ||
        isShellOwnedSelectionCommand(call, entry)
      ) continue;
      recordViolation(
        call.node,
        enclosingEffect(call.node, calls) === null
          ? "shell-controller-mutation"
          : "effect-controller-mutation",
        `invokes ${owner}.${call.name}`
      );
    }
  }

  return [...violations.values()].sort(
    (left, right) => left.line - right.line || left.rule.localeCompare(right.rule)
  );
}

export function workspaceShellViolationsFromSource(
  source: ts.SourceFile,
  options: Readonly<{
    resolvedCoordinatorFactories?: readonly string[];
    runnerNames?: readonly string[];
  }> = {}
): readonly WorkspaceShellViolation[] {
  // Synthetic fixtures have no repository resolver. Callers explicitly model
  // the coordinator factories that the live path resolves and TypeScript checks.
  return classifyWorkspaceShellViolations({
    calls: callOwnershipFromSource(source),
    coordinatorFactories: new Set(options.resolvedCoordinatorFactories ?? []),
    runnerNames: new Set(options.runnerNames ?? []),
    source
  });
}

export function workspaceShellViolations(
  file: string = NMR_WORKSPACE
): readonly WorkspaceShellViolation[] {
  const coordinatorFactories = inspector.imports(file)
    .filter(
      (record) =>
        record.resolved !== null &&
        (
          (
            record.resolved.startsWith(`${COORDINATOR_ROOT}${sep}`) &&
            record.resolved.endsWith("-coordinator.ts")
          ) ||
          record.resolved.endsWith(
            `${sep}job-directory-consequence-executor.ts`
          )
        )
    )
    .flatMap((record) =>
      record.bindings
        .filter(
          (binding) =>
            !binding.typeOnly &&
            /^create.+(?:Coordinator|ConsequenceExecutor)$/.test(
              binding.importedName
            )
        )
        .map((binding) => binding.localName)
    );
  return classifyWorkspaceShellViolations({
    calls: allCallOwnership([file]),
    coordinatorFactories: new Set(coordinatorFactories),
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
