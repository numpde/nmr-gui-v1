// Shared TypeScript AST primitives for the yellow architecture suite. The
// suite inspects resolved source ownership and import topology directly so
// aspirational contracts remain executable without changing production code.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import * as ts from "typescript";

export type ImportBinding = Readonly<{
  importedName: string;
  localName: string;
  typeOnly: boolean;
}>;

export type ImportRecord = Readonly<{
  bindings: readonly ImportBinding[];
  line: number;
  resolved: string | null;
  runtime: boolean;
  source: string;
}>;

export type TypeScriptInspector = Readonly<{
  imports: (path: string) => readonly ImportRecord[];
  line: (path: string, node: ts.Node) => number;
  relative: (path: string) => string;
  runtimeGraph: (
    files: readonly string[]
  ) => ReadonlyMap<string, readonly string[]>;
  text: (path: string) => string;
  tree: (path: string) => ts.SourceFile;
}>;

export function allFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...allFiles(path));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }
  return files.sort();
}

export function isTypeScriptSource(path: string): boolean {
  return /\.tsx?$/.test(path) && !path.endsWith(".d.ts");
}

function loadCompilerOptions(root: string): ts.CompilerOptions {
  const configPath = ts.findConfigFile(root, ts.sys.fileExists, "tsconfig.json");
  if (configPath === undefined) {
    throw new Error(`No tsconfig.json found above ${root}.`);
  }
  const loaded = ts.readConfigFile(configPath, ts.sys.readFile);
  if (loaded.error !== undefined) {
    throw new Error(
      ts.flattenDiagnosticMessageText(loaded.error.messageText, "\n")
    );
  }
  const parsed = ts.parseJsonConfigFileContent(
    loaded.config,
    ts.sys,
    dirname(configPath),
    undefined,
    configPath
  );
  if (parsed.errors.length > 0) {
    throw new Error(
      parsed.errors
        .map((error) =>
          ts.flattenDiagnosticMessageText(error.messageText, "\n")
        )
        .join("\n")
    );
  }
  return parsed.options;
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

function exportBindings(node: ts.ExportDeclaration): ImportBinding[] {
  const clause = node.exportClause;
  if (clause === undefined || ts.isNamespaceExport(clause)) return [];
  return clause.elements.map((element) => ({
    importedName: element.propertyName?.text ?? element.name.text,
    localName: element.name.text,
    typeOnly: node.isTypeOnly || element.isTypeOnly
  }));
}

function declarationIsTypeOnly(
  node: ts.ImportDeclaration,
  bindings: readonly ImportBinding[]
): boolean {
  if (node.importClause === undefined) return false;
  return bindings.length > 0 && bindings.every((binding) => binding.typeOnly);
}

export function createTypeScriptInspector(sourceRoot: string): TypeScriptInspector {
  const resolvedRoot = resolve(sourceRoot);
  const compilerOptions = loadCompilerOptions(resolvedRoot);
  const textCache = new Map<string, string>();
  const syntaxCache = new Map<string, ts.SourceFile>();
  const importCache = new Map<string, readonly ImportRecord[]>();
  const runtimeGraphCache = new Map<string, ReadonlyMap<string, readonly string[]>>();

  const text = (path: string): string => {
    const resolvedPath = resolve(path);
    const cached = textCache.get(resolvedPath);
    if (cached !== undefined) return cached;
    const source = readFileSync(resolvedPath, "utf8");
    textCache.set(resolvedPath, source);
    return source;
  };

  const tree = (path: string): ts.SourceFile => {
    const resolvedPath = resolve(path);
    const cached = syntaxCache.get(resolvedPath);
    if (cached !== undefined) return cached;
    const parsed = ts.createSourceFile(
      resolvedPath,
      text(resolvedPath),
      ts.ScriptTarget.Latest,
      true,
      resolvedPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    syntaxCache.set(resolvedPath, parsed);
    return parsed;
  };

  const normalizedRelative = (path: string): string =>
    relative(resolvedRoot, resolve(path)).split(sep).join("/");

  const line = (path: string, node: ts.Node): number => {
    const source = tree(path);
    return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  };

  const resolveLocalImport = (from: string, specifier: string): string | null => {
    if (!specifier.startsWith(".")) return null;
    const resolvedModule = ts.resolveModuleName(
      specifier,
      resolve(from),
      compilerOptions,
      ts.sys
    ).resolvedModule;
    if (resolvedModule === undefined) return null;
    const target = resolve(resolvedModule.resolvedFileName);
    return target === resolvedRoot || target.startsWith(`${resolvedRoot}${sep}`)
      ? target
      : null;
  };

  const imports = (path: string): readonly ImportRecord[] => {
    const resolvedPath = resolve(path);
    const cached = importCache.get(resolvedPath);
    if (cached !== undefined) return cached;
    const source = tree(resolvedPath);
    const records: ImportRecord[] = [];
    const add = (
      node: ts.Node,
      specifier: string,
      typeOnly: boolean,
      bindings: readonly ImportBinding[]
    ): void => {
      records.push(
        Object.freeze({
          bindings: Object.freeze([...bindings]),
          line: line(resolvedPath, node),
          resolved: resolveLocalImport(resolvedPath, specifier),
          runtime: !typeOnly,
          source: specifier
        })
      );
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
        return;
      }
      if (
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
        return;
      }
      if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteral(node.argument.literal)
      ) {
        add(node, node.argument.literal.text, true, []);
        return;
      }
      if (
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
    const frozen = Object.freeze(records);
    importCache.set(resolvedPath, frozen);
    return frozen;
  };

  const runtimeGraph = (
    files: readonly string[]
  ): ReadonlyMap<string, readonly string[]> => {
    const normalizedFiles = [...new Set(files.map((file) => resolve(file)))].sort();
    const cacheKey = normalizedFiles.join("\0");
    const cached = runtimeGraphCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const inventory = new Set(normalizedFiles);
    const graph = new Map<string, readonly string[]>();
    for (const file of [...inventory].sort()) {
      const dependencies = imports(file)
        .filter(
          (record): record is ImportRecord & { resolved: string } =>
            record.runtime && record.resolved !== null
        )
        .map((record) => record.resolved)
        .filter((dependency) => inventory.has(dependency));
      graph.set(file, Object.freeze([...new Set(dependencies)].sort()));
    }
    const frozen = new Map(graph);
    runtimeGraphCache.set(cacheKey, frozen);
    return frozen;
  };

  return Object.freeze({
    imports,
    line,
    relative: normalizedRelative,
    runtimeGraph,
    text,
    tree
  });
}

export function identifierName(node: ts.Node | undefined): string | null {
  if (node === undefined) return null;
  if (ts.isIdentifier(node) || ts.isStringLiteral(node)) return node.text;
  return null;
}

export function callName(
  node: ts.CallExpression,
  aliases: ReadonlyMap<string, string> = new Map()
): string | null {
  if (ts.isIdentifier(node.expression)) {
    return aliases.get(node.expression.text) ?? node.expression.text;
  }
  if (ts.isPropertyAccessExpression(node.expression)) {
    return node.expression.name.text;
  }
  if (
    ts.isElementAccessExpression(node.expression) &&
    node.expression.argumentExpression !== undefined &&
    ts.isStringLiteral(node.expression.argumentExpression)
  ) {
    return node.expression.argumentExpression.text;
  }
  return null;
}

export function callOwner(node: ts.CallExpression): string | null {
  if (
    !ts.isPropertyAccessExpression(node.expression) &&
    !ts.isElementAccessExpression(node.expression)
  ) {
    return null;
  }
  return node.expression.expression.getText(node.getSourceFile());
}

export function importedAliases(
  records: readonly ImportRecord[]
): ReadonlyMap<string, string> {
  const aliases = new Map<string, string>();
  for (const record of records) {
    for (const binding of record.bindings) {
      if (!binding.typeOnly) aliases.set(binding.localName, binding.importedName);
    }
  }
  return aliases;
}

export function isAsyncFunction(node: ts.Node): boolean {
  if (
    !ts.isFunctionDeclaration(node) &&
    !ts.isFunctionExpression(node) &&
    !ts.isArrowFunction(node) &&
    !ts.isMethodDeclaration(node)
  ) {
    return false;
  }
  return (
    ts.getModifiers(node)?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword
    ) ?? false
  );
}

function hasExportModifier(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword
    ) ?? false)
  );
}

export function typeMembers(type: ts.TypeNode): readonly ts.TypeElement[] {
  if (ts.isTypeLiteralNode(type)) return type.members;
  if (ts.isParenthesizedTypeNode(type)) return typeMembers(type.type);
  if (ts.isIntersectionTypeNode(type)) {
    return type.types.flatMap((member) => typeMembers(member));
  }
  if (
    ts.isTypeReferenceNode(type) &&
    ts.isIdentifier(type.typeName) &&
    type.typeName.text === "Readonly" &&
    type.typeArguments?.length === 1
  ) {
    const argument = type.typeArguments[0];
    return argument === undefined ? [] : typeMembers(argument);
  }
  return [];
}

function memberNames(members: readonly ts.TypeElement[]): string[] {
  const names: string[] = [];
  for (const member of members) {
    if (
      ts.isPropertySignature(member) ||
      ts.isMethodSignature(member) ||
      ts.isGetAccessorDeclaration(member) ||
      ts.isSetAccessorDeclaration(member)
    ) {
      const name = identifierName(member.name);
      if (name !== null) names.push(name);
    }
  }
  return names;
}

function unwrapObjectLiteral(
  expression: ts.Expression
): ts.ObjectLiteralExpression | null {
  let current = expression;
  for (;;) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isNonNullExpression(current)
    ) {
      current = current.expression;
      continue;
    }
    if (
      ts.isCallExpression(current) &&
      ts.isPropertyAccessExpression(current.expression) &&
      current.expression.expression.getText(current.getSourceFile()) === "Object" &&
      current.expression.name.text === "freeze" &&
      current.arguments.length === 1
    ) {
      const argument = current.arguments[0];
      if (argument !== undefined) {
        current = argument;
        continue;
      }
    }
    return ts.isObjectLiteralExpression(current) ? current : null;
  }
}

function isFunctionLikeNode(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}

function directReturnedObjectNames(
  functionNode: ts.FunctionDeclaration
): string[] {
  if (functionNode.body === undefined) return [];
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (node !== functionNode.body && isFunctionLikeNode(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined) {
      const object = unwrapObjectLiteral(node.expression);
      if (object !== null) {
        for (const property of object.properties) {
          if (
            ts.isPropertyAssignment(property) ||
            ts.isMethodDeclaration(property) ||
            ts.isShorthandPropertyAssignment(property) ||
            ts.isGetAccessorDeclaration(property) ||
            ts.isSetAccessorDeclaration(property)
          ) {
            const name = identifierName(property.name);
            if (name !== null) names.push(name);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(functionNode.body);
  return names;
}

export function exportedSurfaceNames(source: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const statement of source.statements) {
    if (!hasExportModifier(statement)) continue;
    if (ts.isInterfaceDeclaration(statement)) {
      names.push(...memberNames(statement.members));
    } else if (ts.isTypeAliasDeclaration(statement)) {
      names.push(...memberNames(typeMembers(statement.type)));
    } else if (ts.isFunctionDeclaration(statement)) {
      names.push(...directReturnedObjectNames(statement));
    }
  }
  return [...new Set(names)].sort();
}

export function exportedCallableNames(source: ts.SourceFile): string[] {
  const names: string[] = [];
  for (const statement of source.statements) {
    if (!hasExportModifier(statement)) continue;
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name !== undefined
    ) {
      names.push(statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (
          ts.isIdentifier(declaration.name) &&
          declaration.initializer !== undefined &&
          (ts.isArrowFunction(declaration.initializer) ||
            ts.isFunctionExpression(declaration.initializer))
        ) {
          names.push(declaration.name.text);
        }
      }
    }
  }
  return [...new Set(names)].sort();
}

export function declaredTypeMemberNames(
  source: ts.SourceFile,
  declarationName: string
): string[] {
  for (const statement of source.statements) {
    if (
      ts.isInterfaceDeclaration(statement) &&
      statement.name.text === declarationName
    ) {
      return memberNames(statement.members).sort();
    }
    if (
      ts.isTypeAliasDeclaration(statement) &&
      statement.name.text === declarationName
    ) {
      return memberNames(typeMembers(statement.type)).sort();
    }
  }
  return [];
}

export function identifierValues(source: ts.SourceFile): Set<string> {
  const values = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) values.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return values;
}

export function stronglyConnectedComponents(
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

    for (const dependency of graph.get(node) ?? []) {
      if (!indices.has(dependency)) {
        connect(dependency);
        const dependencyLowLink = lowLinks.get(dependency);
        const nodeLowLink = lowLinks.get(node);
        if (dependencyLowLink === undefined || nodeLowLink === undefined) {
          throw new Error("Tarjan low-link state is incomplete.");
        }
        lowLinks.set(node, Math.min(nodeLowLink, dependencyLowLink));
      } else if (onStack.has(dependency)) {
        const dependencyIndex = indices.get(dependency);
        const nodeLowLink = lowLinks.get(node);
        if (dependencyIndex === undefined || nodeLowLink === undefined) {
          throw new Error("Tarjan index state is incomplete.");
        }
        lowLinks.set(node, Math.min(nodeLowLink, dependencyIndex));
      }
    }

    if (lowLinks.get(node) !== indices.get(node)) return;
    const component: string[] = [];
    for (;;) {
      const current = stack.pop();
      if (current === undefined) {
        throw new Error("Tarjan stack ended before its component root.");
      }
      onStack.delete(current);
      component.push(current);
      if (current === node) break;
    }
    components.push(component.sort());
  };

  for (const node of [...graph.keys()].sort()) {
    if (!indices.has(node)) connect(node);
  }
  return components;
}
