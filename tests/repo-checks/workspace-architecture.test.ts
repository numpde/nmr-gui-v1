import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = "/repo";
const productionRoot = "app/src";
const workspaceRoot = "app/src/features/workspace";
const workspaceShell = `${workspaceRoot}/Workspace.tsx`;
const requestLifetime = `${workspaceRoot}/request-lifetime.ts`;
const contextTransition = `${workspaceRoot}/workspace-context-transition.ts`;
const contextTransitionExecutor = `${workspaceRoot}/workspace-context-transition-executor.ts`;
const credentialImportRuntime = `${workspaceRoot}/credential-import-runtime.ts`;
const clientSigningCredential = "app/src/auth/client-signing-credential.ts";
const tabLocalRecoveryGuard = `${workspaceRoot}/use-tab-local-recovery-guard.ts`;
const coordinatorRoot = `${workspaceRoot}/coordinators`;
const expectedContextTransitions = [
  "analysis-kind-change",
  "credential-change",
  "job-change",
  "job-identity-conflict",
  "origin-change",
  "project-change"
] as const;

const requiredOrchestrationModules = [
  contextTransition,
  credentialImportRuntime,
  tabLocalRecoveryGuard,
  `${coordinatorRoot}/job-create-coordinator.ts`,
  `${coordinatorRoot}/job-description-update-coordinator.ts`,
  `${coordinatorRoot}/job-cancellation-coordinator.ts`,
  `${coordinatorRoot}/job-deletion-coordinator.ts`,
  `${coordinatorRoot}/job-state-update-coordinator.ts`,
  `${coordinatorRoot}/job-provider-selection-coordinator.ts`,
  `${coordinatorRoot}/authentication-verification-coordinator.ts`,
  `${coordinatorRoot}/analysis-result-read-coordinator.ts`,
  `${coordinatorRoot}/execution-attempt-read-coordinator.ts`,
  `${coordinatorRoot}/job-list-read-coordinator.ts`,
  `${coordinatorRoot}/project-read-coordinator.ts`,
  `${coordinatorRoot}/directory-discovery-read-coordinator.ts`,
  `${coordinatorRoot}/selected-job-read-coordinator.ts`
] as const;

type ImportBinding = Readonly<{
  importedName: string;
  localName: string;
  typeOnly: boolean;
}>;

type ResolvedLocalImport = Readonly<{
  from: string;
  specifier: string;
  target: string | null;
  typeOnly: boolean;
  bindings: readonly ImportBinding[];
  line: number;
}>;

type OwnedCall = Readonly<{
  owner: string;
  name: string;
  line: number;
  node: ts.CallExpression;
}>;

function repoPath(relativePath: string): string {
  return path.join(repoRoot, relativePath);
}

function loadCompilerOptions(): ts.CompilerOptions {
  const configPath = repoPath("app/tsconfig.json");
  const loaded = ts.readConfigFile(configPath, ts.sys.readFile);
  if (loaded.error !== undefined) {
    throw new Error(ts.flattenDiagnosticMessageText(loaded.error.messageText, "\n"));
  }
  const parsed = ts.parseJsonConfigFileContent(
    loaded.config,
    ts.sys,
    path.dirname(configPath),
    undefined,
    configPath
  );
  if (parsed.errors.length > 0) {
    throw new Error(parsed.errors.map((error) =>
      ts.flattenDiagnosticMessageText(error.messageText, "\n")
    ).join("\n"));
  }
  return parsed.options;
}

const compilerOptions = loadCompilerOptions();

function relativeRepoPath(absolutePath: string): string {
  return path.relative(repoRoot, absolutePath).split(path.sep).join("/");
}

function walk(relativePath: string): string[] {
  const absolutePath = repoPath(relativePath);
  if (!existsSync(absolutePath)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(absolutePath, { withFileTypes: true })) {
    const child = path.posix.join(relativePath, entry.name);
    if (entry.isDirectory()) {
      found.push(...walk(child));
    } else {
      found.push(child);
    }
  }
  return found.sort();
}

function productionFiles(): string[] {
  return walk(productionRoot).filter((file) => /\.(?:ts|tsx)$/.test(file));
}

function sourceFile(relativePath: string): ts.SourceFile {
  const source = readFileSync(repoPath(relativePath), "utf8");
  return ts.createSourceFile(
    relativePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    relativePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
}

function stringUnionValues(
  source: ts.SourceFile,
  declarationName: string
): string[] {
  const values: string[] = [];
  const collect = (type: ts.TypeNode): void => {
    if (ts.isUnionTypeNode(type)) {
      type.types.forEach(collect);
    } else if (ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)) {
      values.push(type.literal.text);
    } else if (ts.isParenthesizedTypeNode(type)) {
      collect(type.type);
    }
  };
  for (const statement of source.statements) {
    if (
      ts.isTypeAliasDeclaration(statement) &&
      statement.name.text === declarationName
    ) collect(statement.type);
  }
  return [...new Set(values)].sort();
}

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function moduleStem(relativePath: string): string {
  return relativePath.replace(/(?:\.d)?\.tsx?$/, "");
}

function isProductionCodeSpecifier(specifier: string): boolean {
  if (specifier.includes("?")) return false;
  const extension = path.posix.extname(specifier);
  return extension === "" || /\.[cm]?[jt]sx?$/.test(extension);
}

function resolveLocalModule(
  from: string,
  specifier: string
): string | null {
  if (!specifier.startsWith(".")) return null;
  const resolution = ts.resolveModuleName(
    specifier,
    repoPath(from),
    compilerOptions,
    ts.sys
  ).resolvedModule;
  if (resolution === undefined) return null;
  const relative = relativeRepoPath(resolution.resolvedFileName);
  return relative.startsWith(`${productionRoot}/`) ? relative : null;
}

function importBindings(node: ts.ImportDeclaration): ImportBinding[] {
  const clause = node.importClause;
  if (clause === undefined) return [];
  const bindings: ImportBinding[] = [];
  if (clause.name !== undefined) {
    bindings.push({
      importedName: "default",
      localName: clause.name.text,
      typeOnly: clause.isTypeOnly
    });
  }
  const named = clause.namedBindings;
  if (named !== undefined && ts.isNamespaceImport(named)) {
    bindings.push({
      importedName: "*",
      localName: named.name.text,
      typeOnly: clause.isTypeOnly
    });
  } else if (named !== undefined) {
    for (const element of named.elements) {
      bindings.push({
        importedName: element.propertyName?.text ?? element.name.text,
        localName: element.name.text,
        typeOnly: clause.isTypeOnly || element.isTypeOnly
      });
    }
  }
  return bindings;
}

function declarationIsTypeOnly(
  node: ts.ImportDeclaration,
  bindings: readonly ImportBinding[]
): boolean {
  if (node.importClause === undefined) return false;
  return bindings.length > 0 && bindings.every((binding) => binding.typeOnly);
}

function exportBindings(node: ts.ExportDeclaration): ImportBinding[] {
  const clause = node.exportClause;
  if (clause === undefined || !ts.isNamedExports(clause)) return [];
  return clause.elements.map((element) => ({
    importedName: element.propertyName?.text ?? element.name.text,
    localName: element.name.text,
    typeOnly: node.isTypeOnly || element.isTypeOnly
  }));
}

function resolvedLocalImports(relativePath: string): ResolvedLocalImport[] {
  const source = sourceFile(relativePath);
  const imports: ResolvedLocalImport[] = [];
  const add = (
    node: ts.Node,
    specifier: string,
    typeOnly: boolean,
    bindings: readonly ImportBinding[]
  ) => {
    imports.push({
      from: relativePath,
      specifier,
      target: resolveLocalModule(relativePath, specifier),
      typeOnly,
      bindings,
      line: lineOf(source, node)
    });
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const bindings = importBindings(node);
      add(
        node,
        node.moduleSpecifier.text,
        declarationIsTypeOnly(node, bindings),
        bindings
      );
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const bindings = exportBindings(node);
      add(
        node,
        node.moduleSpecifier.text,
        node.isTypeOnly ||
          (bindings.length > 0 && bindings.every((binding) => binding.typeOnly)),
        bindings
      );
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      add(node, node.argument.literal.text, true, []);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1
    ) {
      const argument = node.arguments[0];
      if (argument !== undefined && ts.isStringLiteral(argument)) {
        add(node, argument.text, false, []);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return imports;
}

function allResolvedLocalImports(): ResolvedLocalImport[] {
  return productionFiles().flatMap(resolvedLocalImports);
}

function runtimeImports(relativePath: string): ResolvedLocalImport[] {
  return resolvedLocalImports(relativePath).filter((edge) => !edge.typeOnly);
}

function runtimeImportGraph(): ReadonlyMap<string, readonly string[]> {
  const files = productionFiles();
  const fileSet = new Set(files);
  return new Map(files.map((file) => [
    file,
    [...new Set(runtimeImports(file)
      .map((edge) => edge.target)
      .filter((target): target is string =>
        target !== null && fileSet.has(target)
      ))].sort()
  ]));
}

function importedNames(relativePath: string): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const edge of resolvedLocalImports(relativePath)) {
    for (const binding of edge.bindings) {
      names.set(binding.localName, binding.importedName);
    }
  }
  const source = sourceFile(relativePath);
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    for (const binding of importBindings(statement)) {
      names.set(binding.localName, binding.importedName);
    }
  }
  return names;
}

function calledName(
  expression: ts.LeftHandSideExpression,
  imports: ReadonlyMap<string, string>
): string | null {
  if (ts.isIdentifier(expression)) {
    return imports.get(expression.text) ?? expression.text;
  }
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  if (
    ts.isElementAccessExpression(expression) &&
    expression.argumentExpression !== undefined &&
    ts.isStringLiteral(expression.argumentExpression)
  ) return expression.argumentExpression.text;
  return null;
}

function callExpressionOwnership(
  names: ReadonlySet<string>
): OwnedCall[] {
  const calls: OwnedCall[] = [];
  for (const owner of productionFiles()) {
    const source = sourceFile(owner);
    const imports = importedNames(owner);
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const name = calledName(node.expression, imports);
        if (name !== null && names.has(name)) {
          calls.push({ owner, name, line: lineOf(source, node), node });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return calls;
}

function hasExportModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((modifier) =>
      modifier.kind === ts.SyntaxKind.ExportKeyword
    ) ?? false);
}

function exportedControllerTypes(
  relativePath: string
): readonly (ts.InterfaceDeclaration | ts.TypeAliasDeclaration)[] {
  return sourceFile(relativePath).statements.filter(
    (statement): statement is ts.InterfaceDeclaration | ts.TypeAliasDeclaration =>
      (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) &&
      hasExportModifier(statement) &&
      /Controller$/.test(statement.name.text)
  );
}

function typeMemberNames(node: ts.Node): string[] {
  const names: string[] = [];
  const visit = (child: ts.Node): void => {
    if (
      (ts.isPropertySignature(child) || ts.isMethodSignature(child)) &&
      child.name !== undefined
    ) {
      if (ts.isIdentifier(child.name) || ts.isStringLiteral(child.name)) {
        names.push(child.name.text);
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return names;
}

function typeReferencesName(node: ts.Node, name: string): boolean {
  let found = false;
  const visit = (child: ts.Node): void => {
    if (
      ts.isTypeReferenceNode(child) &&
      ts.isIdentifier(child.typeName) &&
      child.typeName.text === name
    ) found = true;
    if (!found) ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function directReturnedObject(
  expression: ts.Expression
): ts.ObjectLiteralExpression | null {
  if (ts.isObjectLiteralExpression(expression)) return expression;
  if (
    ts.isCallExpression(expression) &&
    expression.arguments.length === 1
  ) {
    const argument = expression.arguments[0];
    if (argument !== undefined && ts.isObjectLiteralExpression(argument)) {
      return argument;
    }
  }
  return null;
}

function objectSpreadsInReturnedControllerObjects(
  relativePath: string
): readonly ts.SpreadAssignment[] {
  const source = sourceFile(relativePath);
  const spreads: ts.SpreadAssignment[] = [];
  for (const statement of source.statements) {
    if (
      !ts.isFunctionDeclaration(statement) ||
      statement.name === undefined ||
      !/^create.*Controller$/.test(statement.name.text) ||
      statement.body === undefined
    ) continue;
    const visit = (node: ts.Node): void => {
      if (node !== statement && ts.isFunctionLike(node)) return;
      if (ts.isReturnStatement(node) && node.expression !== undefined) {
        const returned = directReturnedObject(node.expression);
        if (returned !== null) {
          spreads.push(...returned.properties.filter(ts.isSpreadAssignment));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(statement.body);
  }
  return spreads;
}

const browserGlobalNames = new Set([
  "document",
  "FileReader",
  "indexedDB",
  "localStorage",
  "navigator",
  "sessionStorage",
  "window"
]);

function browserGlobalUsage(relativePath: string): string[] {
  const source = sourceFile(relativePath);
  const usage: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && browserGlobalNames.has(node.text)) {
      const parent = node.parent;
      const isPropertyName =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) &&
          parent.name === node);
      const isDeclaration =
        (ts.isVariableDeclaration(parent) && parent.name === node) ||
        (ts.isParameter(parent) && parent.name === node) ||
        (ts.isImportSpecifier(parent) && parent.name === node);
      if (!isPropertyName && !isDeclaration) {
        usage.push(`${relativePath}:${lineOf(source, node)} uses ${node.text}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return usage;
}

function containsJsx(relativePath: string): boolean {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (
      ts.isJsxElement(node) ||
      ts.isJsxSelfClosingElement(node) ||
      ts.isJsxFragment(node)
    ) found = true;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile(relativePath));
  return found;
}

function importedRuntimeBindings(edge: ResolvedLocalImport): readonly string[] {
  if (edge.typeOnly) return [];
  if (edge.bindings.length === 0) return ["*"];
  return edge.bindings
    .filter((binding) => !binding.typeOnly)
    .map((binding) => binding.importedName);
}

function targetExportsRunner(target: string): boolean {
  const source = sourceFile(target);
  return source.statements.some((statement) =>
    (ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isVariableStatement(statement)) &&
    hasExportModifier(statement) &&
    (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
      ? statement.name !== undefined && /^run[A-Z]/.test(statement.name.text)
      : statement.declarationList.declarations.some((declaration) =>
          ts.isIdentifier(declaration.name) && /^run[A-Z]/.test(declaration.name.text)
        ))
  );
}

function importsApiRunner(edge: ResolvedLocalImport): boolean {
  if (edge.target === null || !edge.target.startsWith("app/src/api/")) {
    return false;
  }
  const runtimeBindings = importedRuntimeBindings(edge);
  return runtimeBindings.some((name) => /^run[A-Z]/.test(name)) ||
    (runtimeBindings.includes("*") && targetExportsRunner(edge.target));
}

function importViolation(
  edge: ResolvedLocalImport,
  reason: string
): string {
  return `${edge.from}:${edge.line} imports ${edge.specifier}: ${reason}`;
}

function expectNoViolations(violations: readonly string[]): void {
  const ordered = [...violations].sort();
  expect(ordered, ordered.join("\n")).toEqual([]);
}

function pathMatchesAny(target: string, patterns: readonly RegExp[]): boolean {
  const stem = moduleStem(target);
  return patterns.some((pattern) => pattern.test(stem));
}

const controllerModule = /\/(?:use-)?[^/]+-controller$/;
const controllerHookModule = /\/use-[^/]+-controller$/;
const panelComponentModule = /\/[^/]*Panel$/;
const panelModelModule = /\/[^/]+-panel-model$/;
const requestScopeModule = /\/[^/]+-request-scope$/;
const browserModule = /\/(?:browser-[^/]+|[^/]+-browser(?:-[^/]+)?)$/;
const workspacePortsModule = /\/(?:browser-)?workspace-ports$/;

function panelFiles(): string[] {
  return productionFiles().filter((file) => /Panel\.tsx$/.test(file));
}

function panelModelFiles(): string[] {
  return productionFiles().filter((file) => /-panel-model\.ts$/.test(file));
}

function requestPreparationFiles(): string[] {
  return productionFiles().filter((file) => /request-preparation\.ts$/.test(file));
}

function controllerFiles(): string[] {
  return productionFiles().filter((file) =>
    /-controller\.ts$/.test(file) &&
    !/\/use-[^/]+-controller\.ts$/.test(file) &&
    file !== "app/src/ui/published-state-controller.ts"
  );
}

function controllerBindingFiles(): string[] {
  return productionFiles().filter((file) => /\/use-[^/]+-controller\.ts$/.test(file));
}

function coordinatorFiles(): string[] {
  return productionFiles().filter((file) =>
    file.startsWith(`${coordinatorRoot}/`)
  );
}

const coordinatorPortsContracts = [
  {
    file: `${coordinatorRoot}/authentication-verification-coordinator.ts`,
    ports: "AuthenticationVerificationCoordinatorPorts",
    factory: "createAuthenticationVerificationCoordinator",
    controller: "AuthenticationVerificationController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/job-create-coordinator.ts`,
    ports: "JobCreateCoordinatorPorts",
    factory: "createJobCreateCoordinator",
    controller: "JobCreateController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/job-description-update-coordinator.ts`,
    ports: "JobDescriptionUpdateCoordinatorPorts",
    factory: "createJobDescriptionUpdateCoordinator",
    controller: "JobDescriptionUpdateController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/job-cancellation-coordinator.ts`,
    ports: "JobCancellationCoordinatorPorts",
    factory: "createJobCancellationCoordinator",
    controller: "JobCancellationController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/job-deletion-coordinator.ts`,
    ports: "JobDeletionCoordinatorPorts",
    factory: "createJobDeletionCoordinator",
    controller: "JobDeletionController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/job-state-update-coordinator.ts`,
    ports: "JobStateUpdateCoordinatorPorts",
    factory: "createJobStateUpdateCoordinator",
    controller: "JobStateUpdateController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/job-provider-selection-coordinator.ts`,
    ports: "JobProviderSelectionCoordinatorPorts",
    factory: "createJobProviderSelectionCoordinator",
    controller: "JobProviderSelectionController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/selected-job-read-coordinator.ts`,
    ports: "SelectedJobReadCoordinatorPorts",
    factory: "createSelectedJobReadCoordinator",
    controller: "JobDirectoryController",
    requestMembers: ["signedRequests"]
  },
  {
    file: `${coordinatorRoot}/analysis-result-read-coordinator.ts`,
    ports: "AnalysisResultReadCoordinatorPorts",
    factory: "createAnalysisResultReadCoordinator",
    controller: "AnalysisResultController",
    requestMembers: ["listRequests", "resultRequests"]
  },
  {
    file: `${coordinatorRoot}/execution-attempt-read-coordinator.ts`,
    ports: "ExecutionAttemptReadCoordinatorPorts",
    factory: "createExecutionAttemptReadCoordinator",
    controller: "ExecutionAttemptController",
    requestMembers: ["requests"]
  },
  {
    file: `${coordinatorRoot}/job-list-read-coordinator.ts`,
    ports: "JobListReadCoordinatorPorts",
    factory: "createJobListReadCoordinator",
    controller: "JobDirectoryController",
    requestMembers: ["requests"]
  },
  {
    file: `${coordinatorRoot}/project-read-coordinator.ts`,
    ports: "ProjectReadCoordinatorPorts",
    factory: "createProjectReadCoordinator",
    controller: "ProjectDirectoryController",
    requestMembers: ["requests"]
  },
  {
    file: `${coordinatorRoot}/directory-discovery-read-coordinator.ts`,
    ports: "DirectoryDiscoveryReadCoordinatorPorts",
    factory: "createDirectoryDiscoveryReadCoordinator",
    controllers: [
      { member: "analysisKindController", authority: "AnalysisKindController" },
      {
        member: "analysisProviderController",
        authority: "AnalysisProviderController"
      }
    ],
    requestMembers: ["analysisKindRequests", "analysisProviderRequests"]
  }
] as const;

type CoordinatorControllerContract = Readonly<{
  member: string;
  authority: string;
}>;

function coordinatorControllerContracts(
  contract: (typeof coordinatorPortsContracts)[number]
): readonly CoordinatorControllerContract[] {
  if ("controllers" in contract) return contract.controllers;
  return [{ member: "controller", authority: contract.controller }];
}

function portsTypeDeclaration(
  source: ts.SourceFile,
  name: string
): ts.TypeAliasDeclaration | ts.InterfaceDeclaration | undefined {
  return source.statements.find((statement) =>
    (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) &&
    statement.name.text === name
  ) as ts.TypeAliasDeclaration | ts.InterfaceDeclaration | undefined;
}

function portsMemberType(
  declaration: ts.TypeAliasDeclaration | ts.InterfaceDeclaration,
  name: string
): ts.TypeNode | undefined {
  let typeLiteral: ts.TypeLiteralNode | undefined;
  if (ts.isInterfaceDeclaration(declaration)) {
    return declaration.members.find((member): member is ts.PropertySignature =>
      ts.isPropertySignature(member) &&
      ts.isIdentifier(member.name) &&
      member.name.text === name
    )?.type;
  }
  if (ts.isTypeLiteralNode(declaration.type)) {
    typeLiteral = declaration.type;
  } else if (
    ts.isTypeReferenceNode(declaration.type) &&
    ts.isIdentifier(declaration.type.typeName) &&
    declaration.type.typeName.text === "Readonly"
  ) {
    const argument = declaration.type.typeArguments?.[0];
    if (argument !== undefined && ts.isTypeLiteralNode(argument)) {
      typeLiteral = argument;
    }
  }
  const members = typeLiteral?.members;
  return members?.find((member): member is ts.PropertySignature =>
    ts.isPropertySignature(member) &&
    ts.isIdentifier(member.name) &&
    member.name.text === name
  )?.type;
}

function compactTypeText(
  type: ts.TypeNode | undefined,
  source: ts.SourceFile
): string | undefined {
  return type?.getText(source).replace(/\s+/g, "");
}

function importOwners(target: string): string[] {
  return productionFiles().flatMap((file) =>
    runtimeImports(file)
      .filter((edge) => edge.target !== null && moduleStem(edge.target) === target)
      .map(() => file)
  );
}

function signedRequestOwners(): ReadonlySet<string> {
  const source = sourceFile(requestLifetime);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        declaration.name.text !== "SIGNED_REQUEST_OWNERS" ||
        declaration.initializer === undefined
      ) continue;
      let expression: ts.Expression = declaration.initializer;
      if (
        ts.isCallExpression(expression) &&
        expression.arguments.length === 1
      ) {
        const argument = expression.arguments[0];
        if (argument !== undefined) expression = argument;
      }
      if (ts.isAsExpression(expression)) expression = expression.expression;
      if (!ts.isArrayLiteralExpression(expression)) continue;
      return new Set(expression.elements
        .filter(ts.isStringLiteral)
        .map((element) => element.text));
    }
  }
  throw new Error(`${requestLifetime} must declare SIGNED_REQUEST_OWNERS as an array.`);
}

function cycleComponents(
  graph: ReadonlyMap<string, readonly string[]>
): string[][] {
  let nextIndex = 0;
  const indices = new Map<string, number>();
  const lowLinks = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];

  const connect = (node: string): void => {
    indices.set(node, nextIndex);
    lowLinks.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const target of graph.get(node) ?? []) {
      if (!indices.has(target)) {
        connect(target);
        lowLinks.set(node, Math.min(lowLinks.get(node)!, lowLinks.get(target)!));
      } else if (onStack.has(target)) {
        lowLinks.set(node, Math.min(lowLinks.get(node)!, indices.get(target)!));
      }
    }

    if (lowLinks.get(node) !== indices.get(node)) return;
    const component: string[] = [];
    let member: string;
    do {
      member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
    } while (member !== node);
    if (component.length > 1) components.push(component.sort());
  };

  for (const node of graph.keys()) {
    if (!indices.has(node)) connect(node);
  }
  return components;
}

function readableCycle(
  graph: ReadonlyMap<string, readonly string[]>,
  component: readonly string[]
): string {
  const members = new Set(component);
  const start = component[0]!;
  const visit = (node: string, pathSoFar: readonly string[]): string[] | null => {
    for (const target of graph.get(node) ?? []) {
      if (!members.has(target)) continue;
      if (target === start) return [...pathSoFar, target];
      if (!pathSoFar.includes(target)) {
        const cycle = visit(target, [...pathSoFar, target]);
        if (cycle !== null) return cycle;
      }
    }
    return null;
  };
  return (visit(start, [start]) ?? [...component, start]).join(" -> ");
}

describe("workspace architecture", () => {
  it("resolves every production local import", () => {
    const unresolved = allResolvedLocalImports()
      .filter((edge) =>
        edge.specifier.startsWith(".") &&
        isProductionCodeSpecifier(edge.specifier) &&
        edge.target === null
      )
      .map((edge) => `${edge.from}:${edge.line} cannot resolve ${edge.specifier}`);
    expectNoViolations(unresolved);
  });

  it("keeps panels as leaf views", () => {
    const forbidden = [
      controllerModule,
      requestScopeModule,
      /\/page-target$/,
      workspacePortsModule,
      /\/signed-request-runtime$/,
      /\/signed-request-preparation$/,
      /\/request-lifetime$/,
      /\/Workspace$/,
      /\/PanelWorkspace$/,
      /\/client-signing-credential$/
    ];
    const violations = panelFiles().flatMap((file) =>
      resolvedLocalImports(file)
        .filter((edge) => edge.target !== null && pathMatchesAny(edge.target, forbidden))
        .map((edge) => importViolation(edge, "panels may only consume detached view inputs"))
    );
    expectNoViolations(violations);
  });

  it("keeps panel models detached from runtime and orchestration", () => {
    const forbidden = [
      panelComponentModule,
      controllerModule,
      /\/PanelWorkspace$/,
      /\/Workspace$/,
      workspacePortsModule,
      /\/signed-request-runtime$/,
      /\/signed-request-preparation$/,
      /\/request-lifetime$/,
      browserModule
    ];
    const violations = panelModelFiles().flatMap((file) => {
      const source = sourceFile(file);
      const reactImports = source.statements
        .filter(ts.isImportDeclaration)
        .filter((node) => ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text === "react")
        .map((node) => `${file}:${lineOf(source, node)} imports React`);
      const forbiddenImports = resolvedLocalImports(file)
        .filter((edge) => edge.target !== null && pathMatchesAny(edge.target, forbidden))
        .map((edge) => importViolation(edge, "panel models must remain pure and detached"));
      return [...reactImports, ...forbiddenImports];
    });
    expectNoViolations(violations);
  });

  it("keeps request preparation free of diagnostics and full ports", () => {
    const forbidden = [
      workspacePortsModule,
      /\/developer-request(?:-evidence|-secrets)?$/,
      /\/diagnostics\//,
      /\/signed-request-runtime$/,
      /\/request-lifetime$/,
      controllerModule,
      controllerHookModule,
      /\/coordinators\//,
      panelComponentModule,
      panelModelModule,
      /\/PanelWorkspace$/,
      /\/Workspace$/
    ];
    const violations: string[] = [];
    for (const file of requestPreparationFiles()) {
      const source = sourceFile(file);
      for (const statement of source.statements) {
        if (
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === "react"
        ) violations.push(`${file}:${lineOf(source, statement)} imports React`);
      }
      for (const edge of resolvedLocalImports(file)) {
        if (edge.target !== null && pathMatchesAny(edge.target, forbidden)) {
          violations.push(importViolation(edge, "request preparation crosses its signing-only boundary"));
        }
        if (importsApiRunner(edge)) {
          violations.push(importViolation(edge, "request preparation cannot invoke API runners"));
        }
      }
      const visit = (node: ts.Node): void => {
        if (
          (ts.isPropertySignature(node) ||
            ts.isPropertyDeclaration(node) ||
            ts.isPropertyAssignment(node)) &&
          node.name !== undefined &&
          ts.isIdentifier(node.name) &&
          ["renderSecrets", "scopeSecrets"].includes(node.name.text)
        ) {
          violations.push(`${file}:${lineOf(source, node)} exports diagnostic property ${node.name.text}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expectNoViolations(violations);
  });

  it("keeps feature controllers semantic and UI-independent", () => {
    const forbiddenImports = [
      panelComponentModule,
      panelModelModule,
      /\/PanelWorkspace$/,
      workspacePortsModule,
      /\/signed-request-preparation$/
    ];
    const violations: string[] = [];
    for (const file of controllerFiles()) {
      const source = sourceFile(file);
      for (const statement of source.statements) {
        if (
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === "react"
        ) violations.push(`${file}:${lineOf(source, statement)} imports React`);
      }
      for (const edge of resolvedLocalImports(file)) {
        if (
          (edge.target !== null && pathMatchesAny(edge.target, forbiddenImports)) ||
          importsApiRunner(edge)
        ) violations.push(importViolation(edge, "controller import crosses its semantic boundary"));
      }
      for (const declaration of exportedControllerTypes(file)) {
        for (const name of typeMemberNames(declaration)) {
          if (["publish", "revise", "transition"].includes(name)) {
            violations.push(`${file}:${lineOf(source, declaration)} exported ${declaration.name.text} exposes ${name}`);
          }
        }
        if (typeReferencesName(declaration, "PublishedStateController")) {
          violations.push(`${file}:${lineOf(source, declaration)} exported ${declaration.name.text} includes PublishedStateController`);
        }
      }
      for (const spread of objectSpreadsInReturnedControllerObjects(file)) {
        violations.push(`${file}:${lineOf(source, spread)} spreads state into a returned controller object`);
      }
    }
    expectNoViolations(violations);
  });

  it("keeps controller bindings as thin React adapters", () => {
    const violations: string[] = [];
    const forbiddenHookCalls = callExpressionOwnership(
      new Set(["usePublishedStateController"])
    );
    for (const file of controllerBindingFiles()) {
      const source = sourceFile(file);
      const matchingController = moduleStem(file).replace(/\/use-/, "/");
      const reactImports = source.statements
        .filter(ts.isImportDeclaration)
        .filter((node) => ts.isStringLiteral(node.moduleSpecifier) &&
          node.moduleSpecifier.text === "react");
      const syncImported = reactImports.some((node) =>
        importBindings(node).some((binding) =>
          binding.importedName === "useSyncExternalStore" && !binding.typeOnly
        ));
      if (!syncImported) violations.push(`${file} must import useSyncExternalStore`);
      const bindingForbiddenHookCalls = forbiddenHookCalls
        .filter((call) => call.owner === file);
      for (const call of bindingForbiddenHookCalls) {
        violations.push(`${file}:${call.line} calls usePublishedStateController`);
      }
      for (const edge of runtimeImports(file)) {
        if (edge.target !== null && moduleStem(edge.target) === matchingController) {
          continue;
        }
        if (edge.specifier === "react") continue;
        violations.push(importViolation(edge, "runtime imports are limited to React and the matching controller"));
      }
    }
    expectNoViolations(violations);
  });

  it("keeps production composition in its entrypoint owners", () => {
    const resultViewerBootstrap = "app/src/result-viewer-bootstrap.tsx";
    const compositionTargets = new Set(
      controllerBindingFiles().map(moduleStem).concat([
        `${workspaceRoot}/use-signed-request-runtime`,
        `${workspaceRoot}/credential-persistence`,
        `${workspaceRoot}/signed-request-preparation`
      ])
    );
    const violations = allResolvedLocalImports()
      .filter((edge) =>
        !edge.typeOnly &&
        edge.target !== null &&
        compositionTargets.has(moduleStem(edge.target)) &&
        edge.from !== workspaceShell &&
        !(
          moduleStem(edge.target) === `${workspaceRoot}/signed-request-preparation` &&
          edge.from === resultViewerBootstrap
        )
      )
      .map((edge) => importViolation(
        edge,
        "only an owning application entrypoint may consume this composition authority"
      ));
    expectNoViolations(violations);
  });

  it("predeclares every clean orchestration module", () => {
    const missing = requiredOrchestrationModules.filter((file) =>
      !existsSync(repoPath(file))
    );
    expect(missing, `missing clean orchestration modules:\n${missing.join("\n")}`).toEqual([]);
  });

  it("keeps coordinators narrow and independently owned", () => {
    const violations: string[] = [];
    for (const file of coordinatorFiles()) {
      const source = sourceFile(file);
      if (containsJsx(file)) violations.push(`${file} contains JSX`);
      violations.push(...browserGlobalUsage(file));
      for (const statement of source.statements) {
        if (
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === "react"
        ) violations.push(`${file}:${lineOf(source, statement)} imports React`);
      }
      const forbidden = [
        panelComponentModule,
        panelModelModule,
        /\/PanelWorkspace$/,
        controllerHookModule,
        workspacePortsModule
      ];
      for (const edge of resolvedLocalImports(file)) {
        if (edge.target === null) continue;
        if (pathMatchesAny(edge.target, forbidden)) {
          violations.push(importViolation(edge, "coordinator imports a forbidden layer"));
        }
        if (
          edge.target.startsWith(`${coordinatorRoot}/`) &&
          edge.target !== file
        ) violations.push(importViolation(edge, "coordinators cannot import one another"));
      }
    }
    for (const edge of allResolvedLocalImports()) {
      if (
        !edge.typeOnly &&
        edge.target !== null &&
        edge.target.startsWith(`${coordinatorRoot}/`) &&
        edge.from !== workspaceShell
      ) violations.push(importViolation(edge, "only Workspace may runtime-import coordinators"));
    }
    expectNoViolations(violations);
  });

  it("requires exact local coordinator Ports contracts and runtime projections", () => {
    const violations: string[] = [];
    const workspaceSource = sourceFile(workspaceShell);
    const workspaceSatisfies = new Set<string>();
    const visitWorkspace = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.arguments.length === 1
      ) {
        const argument = node.arguments[0];
        if (argument !== undefined && ts.isSatisfiesExpression(argument)) {
          workspaceSatisfies.add(`${node.expression.text}:${argument.type.getText(workspaceSource)}`);
        }
      }
      ts.forEachChild(node, visitWorkspace);
    };
    visitWorkspace(workspaceSource);

    for (const contract of coordinatorPortsContracts) {
      const source = sourceFile(contract.file);
      const declaration = portsTypeDeclaration(source, contract.ports);
      if (declaration === undefined) {
        violations.push(`${contract.file} does not declare ${contract.ports}`);
        continue;
      }
      const controllerContracts = coordinatorControllerContracts(contract);
      const controllerAuthorities = new Map<string, string>(
        controllerContracts.map(({ member, authority }) => [member, authority])
      );
      for (const member of [
        ...controllerContracts.map(({ member }) => member),
        ...contract.requestMembers,
        "signedRequestPreparer"
      ]) {
        const type = portsMemberType(declaration, member);
        if (type === undefined) {
          violations.push(`${contract.file}:${contract.ports} lacks ${member}`);
          continue;
        }
        const text = type.getText(source);
        const controllerAuthority = controllerAuthorities.get(member);
        if (
          controllerAuthority !== undefined &&
          !text.startsWith("Pick<") &&
          text.includes(controllerAuthority)
        ) {
          violations.push(`${contract.file}:${contract.ports}.${member} exposes a full authority type`);
        }
        if (/^(SignedRequestRuntime|SignedRequestPreparer|Job\w+Controller)\s*[;>]/.test(text)) {
          violations.push(`${contract.file}:${contract.ports}.${member} directly exposes a broad type`);
        }
      }

      const legacyDependenciesMarker = ["Coordinator", "Dependencies"].join("");
      if (source.getText().includes(legacyDependenciesMarker)) {
        violations.push(`${contract.file} retains a legacy dependency contract declaration`);
      }
      if (/\bSignedRequestRuntime\b|\bSignedRequestPreparer\b/.test(source.getText())) {
        violations.push(`${contract.file} exposes a broad request transport type`);
      }
      if (/signedRequests\.begin\s*\(\s*["']/.test(source.getText())) {
        violations.push(`${contract.file} selects a request owner through generic begin`);
      }
      if (/signedRequests\.cancel\s*\(/.test(source.getText())) {
        violations.push(`${contract.file} selects a request owner through generic cancel`);
      }
      if (/signedRequestPreparer\.(get|put|json)\s*\(/.test(source.getText())) {
        violations.push(`${contract.file} selects an HTTP method through a generic preparer`);
      }

      let factoryFound = false;
      for (const statement of source.statements) {
        if (!ts.isFunctionDeclaration(statement) || statement.name?.text !== contract.factory) continue;
        factoryFound = true;
        const typeText = statement.parameters[0]?.type?.getText(source);
        if (typeText !== contract.ports) {
          violations.push(`${contract.file}:${contract.factory} does not accept ${contract.ports}`);
        }
      }
      if (!factoryFound) violations.push(`${contract.file} lacks ${contract.factory}`);

      const forbiddenIdentifiers = ["WorkspacePorts", "ControllerRegistry", "ServiceLocator"];
      for (const forbidden of forbiddenIdentifiers) {
        if (new RegExp(`\\b${forbidden}\\b`).test(source.getText())) {
          violations.push(`${contract.file} uses ${forbidden}`);
        }
      }

      if (!workspaceSatisfies.has(`${contract.factory}:${contract.ports}`)) {
        violations.push(`${workspaceShell} does not satisfy ${contract.ports} at ${contract.factory}`);
      }
    }
    for (const binding of [
      'signedRequests.begin("job-create")',
      'signedRequests.cancel("job-create-read")',
      'signedRequests.begin("job-description-update")',
      'signedRequests.begin("job-cancellation")',
      'signedRequests.begin("job-deletion")',
      'signedRequests.begin("job-state-update")',
      'signedRequests.begin("job-provider-selection-read")',
      'signedRequests.begin("job-provider-selection-update")',
      'method: "POST"',
      'method: "PATCH"',
      'method: "PUT"'
    ]) {
      if (!workspaceSource.getText().includes(binding)) {
        violations.push(`${workspaceShell} omits exact transport binding ${binding}`);
      }
    }
    expectNoViolations(violations);
  });

  it("assigns each mutation runner to its matching coordinator", () => {
    const owners = new Map<string, string>([
      ["runAuthenticationVerification", `${coordinatorRoot}/authentication-verification-coordinator.ts`],
      ["runJobCreate", `${coordinatorRoot}/job-create-coordinator.ts`],
      ["runJobDescriptionUpdate", `${coordinatorRoot}/job-description-update-coordinator.ts`],
      ["runJobCancellation", `${coordinatorRoot}/job-cancellation-coordinator.ts`],
      ["runJobDeletion", `${coordinatorRoot}/job-deletion-coordinator.ts`],
      ["runJobStateUpdate", `${coordinatorRoot}/job-state-update-coordinator.ts`],
      ["runJobProviderSelectionRead", `${coordinatorRoot}/job-provider-selection-coordinator.ts`],
      ["runJobProviderSelectionUpdate", `${coordinatorRoot}/job-provider-selection-coordinator.ts`]
    ]);
    const violations = callExpressionOwnership(new Set(owners.keys()))
      .filter((call) => call.owner !== owners.get(call.name))
      .map((call) =>
        `${call.owner}:${call.line} calls ${call.name}; owner must be ${owners.get(call.name)}`
      );
    expectNoViolations(violations);
  });

  it("keeps Job-deletion request construction and execution in its coordinator", () => {
    const owner = `${coordinatorRoot}/job-deletion-coordinator.ts`;
    const calls = callExpressionOwnership(new Set([
      "buildJobDeletionUrl",
      "runJobDeletion"
    ]));

    expect(calls.map((call) => [call.name, call.owner])).toEqual([
      ["buildJobDeletionUrl", owner],
      ["runJobDeletion", owner]
    ]);
    expect(sourceFile(workspaceShell).getText()).not.toContain(
      "buildJobDeletionUrl("
    );
    expect(sourceFile(workspaceShell).getText()).not.toContain(
      "runJobDeletion("
    );
  });

  it("keeps Job-state update request construction and execution in its coordinator", () => {
    const owner = `${coordinatorRoot}/job-state-update-coordinator.ts`;
    const calls = callExpressionOwnership(new Set([
      "buildJobStateUpdateUrl",
      "runJobStateUpdate"
    ]));

    expect(calls.map((call) => [call.name, call.owner])).toEqual([
      ["buildJobStateUpdateUrl", owner],
      ["runJobStateUpdate", owner]
    ]);
    expect(sourceFile(workspaceShell).getText()).not.toContain(
      "buildJobStateUpdateUrl("
    );
    expect(sourceFile(workspaceShell).getText()).not.toContain(
      "runJobStateUpdate("
    );
  });

  it("assigns Job-read transport to its two semantic coordinators", () => {
    const expected = new Map([
      ["app/src/features/workspace/coordinators/job-create-coordinator.ts", "job-create-read"],
      ["app/src/features/workspace/coordinators/selected-job-read-coordinator.ts", "job-read"]
    ]);
    const owners = new Map<string, string[]>();
    for (const call of callExpressionOwnership(new Set(["runJobRead", "buildJobReadUrl"]))) {
      const list = owners.get(call.name) ?? [];
      list.push(call.owner);
      owners.set(call.name, list);
    }
    expect(owners.get("runJobRead")).toEqual([...expected.keys()]);
    expect(owners.get("buildJobReadUrl")).toEqual([...expected.keys()]);
    expect(sourceFile(workspaceShell).getText()).not.toContain("runJobRead(");
    expect(sourceFile(workspaceShell).getText()).not.toContain("buildJobReadUrl(");
    for (const [file, owner] of expected) {
      const source = sourceFile(file).getText();
      expect(source).toContain(`\"${owner}\"`);
      expect(source).toContain('Rfc9421SignedRequest<"GET", undefined>');
    }
    const selectedImporters = allResolvedLocalImports()
      .filter((edge) => edge.target === `${coordinatorRoot}/selected-job-read-coordinator.ts` && !edge.typeOnly)
      .map((edge) => edge.from);
    expect(selectedImporters).toEqual([workspaceShell]);
  });

  it("assigns AnalysisResult URL construction to its exact owners", () => {
    const workspaceOwner = `${coordinatorRoot}/analysis-result-read-coordinator.ts`;
    const viewerOwner = "app/src/features/result-viewer/result-viewer-loader.ts";
    expect(callExpressionOwnership(
      new Set(["buildJobAnalysisResultListUrl"])
    ).map((call) => call.owner)).toEqual([workspaceOwner]);
    expect(callExpressionOwnership(
      new Set(["buildJobAnalysisResultReadUrl"])
    ).map((call) => call.owner)).toEqual([viewerOwner, workspaceOwner]);
    expect(sourceFile(workspaceShell).getText()).not.toMatch(/buildJobAnalysisResult(?:List|Read)Url\s*\(/);
  });

  it("assigns ExecutionAttempt transport to its exact coordinator", () => {
    const expected = `${coordinatorRoot}/execution-attempt-read-coordinator.ts`;
    for (const name of [
      "runJobExecutionAttemptList",
      "buildJobExecutionAttemptListUrl"
    ]) {
      expect(callExpressionOwnership(new Set([name])).map((call) => call.owner))
        .toEqual([expected]);
    }
    const workspaceSource = sourceFile(workspaceShell).getText();
    expect(workspaceSource).not.toMatch(/runJobExecutionAttemptList\s*\(/);
    expect(workspaceSource).not.toMatch(/buildJobExecutionAttemptListUrl\s*\(/);
  });

  it("assigns Job-list transport to its exact coordinator", () => {
    const expected = `${coordinatorRoot}/job-list-read-coordinator.ts`;
    const coordinatorSource = sourceFile(expected);
    for (const name of ["runJobList", "buildJobListUrl"]) {
      expect(callExpressionOwnership(new Set([name])).map((call) => call.owner))
        .toEqual([expected]);
    }
    expect(sourceFile(workspaceShell).getText()).not.toMatch(/runJobList\s*\(/);
    expect(sourceFile(workspaceShell).getText()).not.toMatch(/buildJobListUrl\s*\(/);
    const ports = portsTypeDeclaration(
      coordinatorSource,
      "JobListReadCoordinatorPorts"
    );
    const run = portsTypeDeclaration(coordinatorSource, "JobListRequestRun");
    expect(ports).toBeDefined();
    expect(run).toBeDefined();
    expect(ts.isTypeAliasDeclaration(run!)).toBe(true);
    expect((run as ts.TypeAliasDeclaration).type.getText(coordinatorSource))
      .toBe('SignedRequestRun<"job-list">');
    expect(portsMemberType(ports!, "requests")?.getText(coordinatorSource))
      .toContain("begin: () => JobListRequestRun");
    expect(portsMemberType(ports!, "requests")?.getText(coordinatorSource))
      .toContain('SignedReadOptions<"job-list", JobListResult>');
    expect(portsMemberType(ports!, "signedRequestPreparer")?.getText(coordinatorSource))
      .toContain('Rfc9421SignedRequest<"GET", undefined>');
  });

  it("assigns Project discovery transport to its exact coordinator", () => {
    const expected = `${coordinatorRoot}/project-read-coordinator.ts`;
    const coordinatorSource = sourceFile(expected);
    for (const name of ["runProjectList", "buildProjectListUrl"]) {
      expect(callExpressionOwnership(new Set([name])).map((call) => call.owner))
        .toEqual([expected]);
    }
    const workspaceSource = sourceFile(workspaceShell).getText();
    expect(workspaceSource).not.toMatch(/runProjectList\s*\(/);
    expect(workspaceSource).not.toMatch(/buildProjectListUrl\s*\(/);
    const ports = portsTypeDeclaration(
      coordinatorSource,
      "ProjectReadCoordinatorPorts"
    );
    const run = portsTypeDeclaration(coordinatorSource, "ProjectListRequestRun");
    expect(ports).toBeDefined();
    expect(run).toBeDefined();
    expect(ts.isTypeAliasDeclaration(run!)).toBe(true);
    expect((run as ts.TypeAliasDeclaration).type.getText(coordinatorSource))
      .toBe('SignedRequestRun<"project-list">');
    expect(portsMemberType(ports!, "requests")?.getText(coordinatorSource))
      .toContain("begin: () => ProjectListRequestRun");
    expect(portsMemberType(ports!, "requests")?.getText(coordinatorSource))
      .toContain('SignedReadOptions<"project-list", ProjectListResult>');
    expect(portsMemberType(ports!, "signedRequestPreparer")?.getText(coordinatorSource))
      .toContain('Rfc9421SignedRequest<"GET", undefined>');
    const importers = allResolvedLocalImports()
      .filter((edge) => edge.target === expected && !edge.typeOnly)
      .map((edge) => edge.from);
    expect(importers).toEqual([workspaceShell]);
  });

  it("assigns hierarchical directory discovery transport to its exact coordinator", () => {
    const expected =
      `${coordinatorRoot}/directory-discovery-read-coordinator.ts`;
    const coordinatorSource = sourceFile(expected);
    for (const name of [
      "runAnalysisKindList",
      "buildAnalysisKindListUrl",
      "runAnalysisProviderList",
      "buildAnalysisProviderListUrl"
    ]) {
      expect(callExpressionOwnership(new Set([name])).map((call) => call.owner))
        .toEqual([expected]);
    }

    const ports = portsTypeDeclaration(
      coordinatorSource,
      "DirectoryDiscoveryReadCoordinatorPorts"
    );
    const analysisKindRun = portsTypeDeclaration(
      coordinatorSource,
      "AnalysisKindListRequestRun"
    );
    const analysisProviderRun = portsTypeDeclaration(
      coordinatorSource,
      "AnalysisProviderListRequestRun"
    );
    expect(ports).toBeDefined();
    expect(analysisKindRun).toBeDefined();
    expect(analysisProviderRun).toBeDefined();
    expect(ts.isTypeAliasDeclaration(analysisKindRun!)).toBe(true);
    expect(ts.isTypeAliasDeclaration(analysisProviderRun!)).toBe(true);
    expect(
      (analysisKindRun as ts.TypeAliasDeclaration).type.getText(
        coordinatorSource
      )
    ).toBe('SignedRequestRun<"analysis-kind-list">');
    expect(
      (analysisProviderRun as ts.TypeAliasDeclaration).type.getText(
        coordinatorSource
      )
    ).toBe('SignedRequestRun<"analysis-provider-list">');
    const analysisKindRequests = compactTypeText(
      portsMemberType(ports!, "analysisKindRequests"),
      coordinatorSource
    );
    const analysisProviderRequests = compactTypeText(
      portsMemberType(ports!, "analysisProviderRequests"),
      coordinatorSource
    );
    expect(analysisKindRequests).toContain(
      "begin:()=>AnalysisKindListRequestRun"
    );
    expect(analysisKindRequests).toContain(
      'SignedReadOptions<"analysis-kind-list",AnalysisKindListResult>'
    );
    expect(analysisProviderRequests).toContain(
      "begin:()=>AnalysisProviderListRequestRun"
    );
    expect(analysisProviderRequests).toContain(
      'SignedReadOptions<"analysis-provider-list",AnalysisProviderListResult>'
    );
    expect(
      portsMemberType(ports!, "signedRequestPreparer")?.getText(
        coordinatorSource
      )
    ).toContain('Rfc9421SignedRequest<"GET", undefined>');
  });

  it("centralizes context-transition request-owner plans", () => {
    const violations: string[] = [];
    if (existsSync(repoPath(contextTransition))) {
      const source = sourceFile(contextTransition);
      const forbidden = [
        controllerModule,
        workspacePortsModule,
        /\/signed-request-runtime$/,
        /\/signed-request-preparation$/,
        /\/PanelWorkspace$/,
        panelComponentModule
      ];
      for (const statement of source.statements) {
        if (
          ts.isImportDeclaration(statement) &&
          ts.isStringLiteral(statement.moduleSpecifier) &&
          statement.moduleSpecifier.text === "react"
        ) violations.push(`${contextTransition}:${lineOf(source, statement)} imports React`);
      }
      for (const edge of resolvedLocalImports(contextTransition)) {
        if (edge.target === null) continue;
        if (pathMatchesAny(edge.target, forbidden) || importsApiRunner(edge)) {
          violations.push(importViolation(edge, "context transition must remain pure"));
        }
        if (edge.target === requestLifetime) {
          const allowed = edge.bindings.every((binding) =>
            binding.importedName === "SIGNED_REQUEST_OWNERS" ||
            (binding.importedName === "SignedRequestOwner" && binding.typeOnly)
          );
          if (!allowed) violations.push(importViolation(edge, "only owner inventory and type may cross this boundary"));
        }
      }
    }

    const ownerLiterals = signedRequestOwners();
    for (const file of productionFiles()) {
      if (file === requestLifetime || file === contextTransition) continue;
      const source = sourceFile(file);
      const visit = (node: ts.Node): void => {
        if (
          ts.isArrayLiteralExpression(node) &&
          node.elements.some((element) =>
            ts.isStringLiteral(element) && ownerLiterals.has(element.text)
          )
        ) violations.push(`${file}:${lineOf(source, node)} contains a distributed signed-request-owner inventory`);
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    for (const call of callExpressionOwnership(new Set(["cancelMany"]))) {
      const argument = call.node.arguments[0];
      if (argument !== undefined && ts.isArrayLiteralExpression(argument)) {
        violations.push(`${call.owner}:${call.line} passes an owner array directly to cancelMany`);
      }
    }
    expectNoViolations(violations);
  });

  it("moves transition execution to the workspace-context-transition-executor", () => {
    const violations: string[] = [];
    const importers = importOwners(moduleStem(contextTransitionExecutor));
    for (const importer of importers) {
      if (importer !== workspaceShell) {
        violations.push(`${importer} runtime-imports workspace-context-transition-executor`);
      }
    }
    if (!existsSync(repoPath(contextTransitionExecutor))) {
      violations.push(`${contextTransitionExecutor} does not exist`);
    }
    expectNoViolations(violations);
  });

  it("keeps workspace-context-transition planning pure", () => {
    const violations: string[] = [];
    const source = sourceFile(contextTransition);
    const sourceText = readFileSync(repoPath(contextTransition), "utf8");
    const forbiddenRuntimeImports = [
      /workspace-ports$/,
      /signed-request-runtime$/,
      /signed-request-preparation$/,
      /PanelWorkspace$/,
      /use-.*-controller$/,
      /-controller$/,
      /Workspace$/
    ];
    for (const edge of resolvedLocalImports(contextTransition)) {
      if (edge.target === null || edge.typeOnly) continue;
      if (pathMatchesAny(edge.target, forbiddenRuntimeImports)) {
        violations.push(importViolation(edge, "workspace-context-transition must remain pure"));
      }
    }
    if (!/export type WorkspaceContextTransition =/.test(sourceText)) {
      violations.push(`${contextTransition} no longer exports WorkspaceContextTransition`);
    }
    if (!/satisfies Readonly<Record<WorkspaceContextTransition, Readonly<Record<SignedRequestOwner, TransitionEffect>>>/.test(sourceText)) {
      violations.push(`${contextTransition} missing exhaustive request-matrix proof`);
    }
    if (!/satisfies Readonly<Record<WorkspaceContextTransition, Readonly<Record<WorkspaceFeatureRef, TransitionEffect>>>/.test(sourceText)) {
      violations.push(`${contextTransition} missing exhaustive feature-matrix proof`);
    }
    const hasTransitionTypeAssertion = Object.values(
      source.statements
    ).some((statement) =>
      ts.isTypeAliasDeclaration(statement) &&
      statement.name.text === "WorkspaceContextTransition"
    );
    if (!hasTransitionTypeAssertion) {
      violations.push(`${contextTransition}: WorkspaceContextTransition must be a literal union`);
    }
    const observedTransitions = stringUnionValues(
      source,
      "WorkspaceContextTransition"
    );
    const expectedTransitions = [...expectedContextTransitions].sort();
    if (
      JSON.stringify(observedTransitions) !== JSON.stringify(expectedTransitions)
    ) {
      violations.push(
        `${contextTransition}: WorkspaceContextTransition ${JSON.stringify(
          observedTransitions
        )} does not equal ${JSON.stringify(expectedTransitions)}`
      );
    }
    expectNoViolations(violations);
  });

  it("assigns transition execution and context resets to the transition executor", () => {
    const violations: string[] = [];
    const transitionExternalOwners = new Set<string>([
      contextTransitionExecutor,
      ...controllerFiles(),
      ...controllerBindingFiles()
    ]);
    const allowedTransitionResetNames = new Set(["reset", "resetForContext"]);

    for (const owner of productionFiles()) {
      if (transitionExternalOwners.has(owner)) continue;
      const source = sourceFile(owner);
      const imports = importedNames(owner);
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
          const name = calledName(node.expression, imports);
          if (name !== null && allowedTransitionResetNames.has(name)) {
            violations.push(`${owner}:${lineOf(source, node)} calls ${name}; transition reset/cancel authority must stay in executor`);
            return;
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }

    for (const owner of productionFiles()) {
      if (owner === contextTransitionExecutor) continue;
      const source = sourceFile(owner);
      const imports = importedNames(owner);
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
          const name = calledName(node.expression, imports);
          if (name === "cancelMany") {
            violations.push(`${owner}:${lineOf(source, node)} calls cancelMany outside executor`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }

    if (!existsSync(repoPath(contextTransitionExecutor))) {
      violations.push(`${contextTransitionExecutor} does not exist`);
    }

    for (const call of callExpressionOwnership(new Set(["cancelMany"]))) {
      if (call.owner !== contextTransitionExecutor && call.owner !== requestLifetime) {
        violations.push(`${call.owner}:${call.line} calls cancelMany`);
      }
    }
    expectNoViolations(violations);
  });

  it("isolates browser credential import and tab recovery workflows", () => {
    const violations: string[] = [];
    for (const file of productionFiles()) {
      const source = sourceFile(file);
      if (file !== credentialImportRuntime) {
        const fileReaderUsage = browserGlobalUsage(file)
          .filter((usage) => usage.endsWith("uses FileReader"));
        violations.push(...fileReaderUsage.map((usage) =>
          `${usage}; owner must be ${credentialImportRuntime}`
        ));
      }
      if (file !== tabLocalRecoveryGuard) {
        const visit = (node: ts.Node): void => {
          if (ts.isStringLiteral(node) && node.text === "beforeunload") {
            violations.push(`${file}:${lineOf(source, node)} uses beforeunload; owner must be ${tabLocalRecoveryGuard}`);
          }
          ts.forEachChild(node, visit);
        };
        visit(source);
      }
    }
    for (const call of callExpressionOwnership(new Set(["importClientSigningJson"]))) {
      if (call.owner !== credentialImportRuntime) {
        violations.push(`${call.owner}:${call.line} invokes importClientSigningJson; owner must be ${credentialImportRuntime}`);
      }
    }
    for (const target of [moduleStem(credentialImportRuntime), moduleStem(tabLocalRecoveryGuard)]) {
      for (const owner of importOwners(target)) {
        if (owner !== workspaceShell) {
          violations.push(`${owner} runtime-imports ${target}; only ${workspaceShell} may consume it`);
        }
      }
    }
    expectNoViolations(violations);
  });

  it("keeps credential document admission at the runtime handoff", () => {
    const credentialSource = sourceFile(clientSigningCredential);
    const violations: string[] = [];
    let predicateIsTyped = false;
    let importerInputIsBounded = false;
    let importerRechecksBudget = false;

    for (const statement of credentialSource.statements) {
      if (!ts.isFunctionDeclaration(statement) || statement.name === undefined) {
        continue;
      }
      if (statement.name.text === "clientSigningDocumentFitsByteLimit") {
        predicateIsTyped = statement.type !== undefined &&
          ts.isTypePredicateNode(statement.type) &&
          statement.type.type !== undefined &&
          statement.type.type.getText(credentialSource).includes(
            "ByteBoundedClientSigningDocumentText"
          );
      }
      if (statement.name.text !== "importClientSigningJson") continue;
      const inputType = statement.parameters[0]?.type;
      importerInputIsBounded = inputType !== undefined &&
        inputType.getText(credentialSource).includes(
          "ByteBoundedClientSigningDocumentText"
        );
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === "clientSigningDocumentFitsByteLimit") {
          importerRechecksBudget = true;
        }
        ts.forEachChild(node, visit);
      };
      if (statement.body !== undefined) visit(statement.body);
    }

    if (!predicateIsTyped) {
      violations.push(`${clientSigningCredential} does not expose a byte-admission type predicate`);
    }
    if (!importerInputIsBounded) {
      violations.push(`${clientSigningCredential} importer accepts raw text`);
    }
    if (importerRechecksBudget) {
      violations.push(`${clientSigningCredential} importer duplicates byte admission`);
    }

    for (const call of callExpressionOwnership(
      new Set(["clientSigningDocumentFitsByteLimit", "importClientSigningJson"])
    )) {
      if (call.owner !== credentialImportRuntime) {
        violations.push(`${call.owner}:${call.line} invokes ${call.name}; owner must be ${credentialImportRuntime}`);
      }
    }

    for (const owner of productionFiles()) {
      if (owner === clientSigningCredential || owner === credentialImportRuntime) continue;
      for (const binding of importedNames(owner).values()) {
        if (binding === "CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES") {
          violations.push(`${owner} imports the credential document size policy`);
        }
      }
      const source = sourceFile(owner);
      const visit = (node: ts.Node): void => {
        if (ts.isAsExpression(node) &&
            node.type.getText(source).includes("ByteBoundedClientSigningDocumentText")) {
          violations.push(`${owner}:${lineOf(source, node)} manufactures admitted text with a cast`);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expectNoViolations(violations);
  });

  it("keeps the production runtime import graph acyclic", () => {
    const graph = runtimeImportGraph();
    const cycles = cycleComponents(graph).map((component) =>
      readableCycle(graph, component)
    );
    expectNoViolations(cycles);
  });
});
