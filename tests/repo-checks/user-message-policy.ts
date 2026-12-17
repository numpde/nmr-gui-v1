import { readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

const contentNames = /^(?:messages?|text|labels?|title|heading|caption|description|hints?|summary|notice|placeholder|prompt|alt|aria-label|disabledReason|[a-zA-Z]+(?:Label|Message|Hint|Title|Description))$/;
const copyName = /(?:MESSAGES?|HINTS?|LABELS?|COPY|TEXT|NOTICES?|INSTRUCTIONS)$|(?:Messages?|Hints?|Labels?|Notices?|Instructions)$|^(?:messages?|hints?|labels?|text|notices?|instructions)$/;
const messageFields = /^(?:message|statusMessage|failureMessage|notice|hint)$/;

export type MessageFinding = Readonly<{
  kind: "violation" | "review";
  rule: string;
  file: string;
  line: number;
  detail: string;
}>;

export type UserMessage = Readonly<{
  file: string;
  line: number;
  text: string;
  owner: string;
  consumers: readonly string[];
  source?: Readonly<{ start: number; end: number; form: "expression" | "jsx-attribute" | "jsx-text"; arguments?: readonly string[] }>;
}>;

type Definition = { node: ts.Node; symbol: ts.Symbol | undefined; message: UserMessage };

function unwrap(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
  return node;
}

function propertyName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  if ((ts.isPropertyAssignment(node) || ts.isPropertySignature(node) || ts.isJsxAttribute(node)) &&
    (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))) return node.name.text;
  return undefined;
}

function ownerNode(node: ts.Node): ts.Node {
  for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
    if (ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent) ||
      ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) return parent;
  }
  return node;
}

function staticJsxText(node: ts.Node): string | undefined {
  if (ts.isJsxText(node)) return node.text;
  if (ts.isJsxExpression(node) && node.expression !== undefined && ts.isStringLiteralLike(node.expression)) return node.expression.text;
  if (!ts.isJsxElement(node) || !/^(?:p|button|label|dt|dd|h[1-6]|small|li|legend|summary|span|em|strong|b|i|code|sup|sub|a)$/.test(node.openingElement.tagName.getText())) return undefined;
  const parts = node.children.map(staticJsxText);
  return parts.some((part) => part === undefined) ? undefined : parts.join("");
}

function insideStaticJsx(node: ts.Node): boolean {
  for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
    if (ts.isJsxElement(parent) && staticJsxText(parent) !== undefined) return true;
    if (ts.isStatement(parent)) return false;
  }
  return false;
}

function visibleLiteral(node: ts.Node, checker: ts.TypeChecker): boolean {
  if (ts.isJsxElement(node)) return staticJsxText(node) !== undefined && !insideStaticJsx(node);
  if (ts.isJsxText(node)) return !insideStaticJsx(node);
  if (!ts.isStringLiteralLike(node) && !ts.isTemplateExpression(node)) return false;
  let child: ts.Node = node;
  for (let parent: ts.Node | undefined = node.parent; parent !== undefined; child = parent, parent = parent.parent) {
    if (ts.isTypeNode(parent)) return false;
    if (ts.isTemplateSpan(parent) || ts.isTemplateExpression(parent)) return false;
    if (ts.isPropertyAssignment(parent) && parent.name === child) return false;
    if (ts.isJsxAttribute(parent)) return contentNames.test(propertyName(parent) ?? "");
    if (ts.isPropertyAssignment(parent) && contentNames.test(propertyName(parent) ?? "")) return true;
    if (ts.isConditionalExpression(parent) && parent.condition === child) return false;
    if (ts.isBinaryExpression(parent) && ![ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.EqualsToken].includes(parent.operatorToken.kind)) return false;
    if (ts.isJsxExpression(parent)) return ts.isJsxAttribute(parent.parent)
      ? contentNames.test(propertyName(parent.parent) ?? "") : !insideStaticJsx(parent);
    if (ts.isVariableDeclaration(parent)) return copyName.test(parent.name.getText());
    if (ts.isBinaryExpression(parent) && parent.right === child &&
      ["textContent", "innerText"].includes(propertyName(parent.left) ?? "")) return true;
    if (ts.isReturnStatement(parent)) {
      const owner = ownerNode(parent);
      return (ts.isFunctionDeclaration(owner) || ts.isMethodDeclaration(owner)) &&
        /(?:message|label|hint|display|reason)/i.test(owner.name?.getText() ?? "");
    }
    if (ts.isNewExpression(parent)) return parent.arguments?.[0] === child && /(?:^|\.)\w*Error$/.test(parent.expression.getText()) && /\s|^[A-Z][a-z]+[.!]?$/.test(literalText(node));
    if (ts.isCallExpression(parent)) {
      if (!/^(?:report[A-Z]\w*|setError|setMessage|toast|alert|notify)$/.test(propertyName(parent.expression) ?? parent.expression.getText())) return false;
      const index = parent.arguments.findIndex((argument) => argument === child);
      const parameter = checker.getResolvedSignature(parent)?.parameters[index];
      return parameter === undefined ? index === 0 : contentNames.test(parameter.name);
    }
    if (ts.isFunctionLike(parent)) return false;
    if (ts.isStatement(parent)) return false;
  }
  return false;
}

function literalText(node: ts.Node): string {
  if (ts.isJsxElement(node)) return (staticJsxText(node) ?? "").replace(/\s+/g, " ").trim();
  if (ts.isJsxText(node)) return node.text.replace(/\s+/g, " ").trim();
  if (ts.isStringLiteralLike(node)) return node.text.replace(/\s+/g, " ").trim();
  if (ts.isTemplateExpression(node)) return (node.head.text + node.templateSpans.map((span) =>
    `\uFFFC${span.literal.text}`).join("")).replace(/\s+/g, " ").trim();
  return "";
}

function definitionSource(node: ts.Node): UserMessage["source"] {
  if (ts.isJsxElement(node)) {
    return node.children.length === 1 && ts.isJsxText(node.children[0]!)
      ? { start: node.children[0]!.pos, end: node.children[0]!.end, form: "jsx-text" } : undefined;
  }
  return { start: ts.isJsxText(node) ? node.pos : node.getStart(), end: node.end,
    form: ts.isJsxText(node) ? "jsx-text" : ts.isJsxAttribute(node.parent) ? "jsx-attribute" : "expression",
    ...(ts.isTemplateExpression(node) ? { arguments: node.templateSpans.map((span) => span.expression.getText()) } : {}) };
}

function symbolFor(checker: ts.TypeChecker, node: ts.Node): ts.Symbol | undefined {
  let symbol = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
    ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  return symbol;
}

function feature(file: string): string | undefined {
  return /(?:^|\/)features\/([^/]+)\//.exec(file)?.[1];
}

function hasReaderTerminology(text: string): boolean {
  // Protocol references and URLs are values, even when authored literally in a display.
  return /\busers?\b/i.test(text.replace(/\b[a-z][a-z0-9+.-]*:[^\s<>"']+/g, ""));
}

function supplementaryReaderCopy(node: ts.Node, checker: ts.TypeChecker): boolean {
  let child = node;
  for (let parent = node.parent; parent !== undefined; child = parent, parent = parent.parent) {
    if (ts.isTypeNode(parent)) return false;
    if (ts.isPropertyAssignment(parent) && parent.name === child) return false;
    if (ts.isVariableDeclaration(parent)) return /(?:ERROR_REASONS|FAILURES?)$/.test(parent.name.getText());
    if (ts.isCallExpression(parent)) {
      const index = parent.arguments.findIndex(argument => argument === child);
      const parameter = checker.getResolvedSignature(parent)?.parameters[index];
      return parameter !== undefined && contentNames.test(parameter.name);
    }
    if (ts.isStatement(parent) || ts.isFunctionLike(parent)) return false;
  }
  return false;
}

/** Finds mechanically visible copy and ownership risks. Review findings require context; they are not semantic proof. */
export function inspectUserMessages(program: ts.Program, files: readonly string[]): {
  inventory: UserMessage[];
  findings: MessageFinding[];
} {
  const checker = program.getTypeChecker();
  const sources = files.flatMap((file) => {
    const source = program.getSourceFile(file);
    return source === undefined || /\/generated\//.test(file) ? [] : [source];
  });
  const findings: MessageFinding[] = [];
  const definitions: Definition[] = [];
  const references = new Map<ts.Symbol, Set<string>>();
  const add = (rule: string, node: ts.Node, detail: string): void => {
    const source = node.getSourceFile();
    findings.push({ rule, kind: rule === "copy-in-type" || rule === "copy-in-control" || rule === "reader-terminology" ? "violation" : "review", file: source.fileName,
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, detail });
  };
  for (const source of sources) {
    function visit(node: ts.Node): void {
      if (ts.isIdentifier(node)) {
        const symbol = symbolFor(checker, node);
        if (symbol !== undefined && !ts.isImportSpecifier(node.parent) && !ts.isExportSpecifier(node.parent) &&
          !((ts.isVariableDeclaration(node.parent) || ts.isFunctionDeclaration(node.parent)) && node.parent.name === node)) {
          const consumers = references.get(symbol) ?? new Set<string>();
          consumers.add(source.fileName);
          references.set(symbol, consumers);
        }
      }
      const visible = visibleLiteral(node, checker);
      if (!visible && (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
        supplementaryReaderCopy(node, checker) && hasReaderTerminology(literalText(node))) {
        add("reader-terminology", node, "Address the reader directly or name the credential, account or signing identity instead of user/users.");
      }
      if (visible) {
        const text = literalText(node);
        if (/[\p{L}]/u.test(text)) {
          const owner = ownerNode(node);
          const name = (ts.isVariableDeclaration(owner) || ts.isFunctionDeclaration(owner) ||
            ts.isMethodDeclaration(owner) || ts.isPropertyDeclaration(owner)) ? owner.name : undefined;
          const copyOwner = (ts.isVariableDeclaration(owner) &&
            (copyName.test(owner.name.getText()) || (owner.initializer !== undefined &&
              (ts.isStringLiteralLike(unwrap(owner.initializer)) || ts.isTemplateExpression(unwrap(owner.initializer)))))) ||
            ((ts.isFunctionDeclaration(owner) || ts.isMethodDeclaration(owner)) && /message|label|hint|reason/i.test(name?.getText() ?? ""));
          const sourceSpan = definitionSource(node);
          definitions.push({ node,
            symbol: name === undefined || !copyOwner ? undefined : symbolFor(checker, name),
            message: { file: source.fileName,
              line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
              text, owner: name?.getText() ?? "inline", consumers: [], ...(sourceSpan === undefined ? {} : { source: sourceSpan }) } });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }

  const copyDeclarations = new Set<ts.Declaration>();
  for (const { node, symbol } of definitions) {
    if (symbol?.valueDeclaration) copyDeclarations.add(symbol.valueDeclaration);
    const property = ts.findAncestor(node, ts.isPropertyAssignment);
    if (property && unwrap(property.initializer) === node) copyDeclarations.add(property);
  }
  function copyValue(expression: ts.Expression | ts.QualifiedName, seen = new Set<ts.Symbol>()): boolean {
    if (!ts.isQualifiedName(expression)) expression = unwrap(expression);
    if (messageFields.test(propertyName(expression) ?? "")) return true;
    const symbol = symbolFor(checker, expression);
    if (symbol === undefined || seen.has(symbol)) return false;
    const declaration = symbol.valueDeclaration;
    if (declaration === undefined) return false;
    if (copyDeclarations.has(declaration)) return true;
    if (!ts.isIdentifier(expression)) return false;
    seen.add(symbol);
    if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
      return copyValue(declaration.initializer, seen);
    }
    if (ts.isBindingElement(declaration)) return messageFields.test(declaration.propertyName?.getText() ?? declaration.name.getText());
    return false;
  }
  function comparesWording(expression: ts.Expression): boolean {
    const type = checker.getTypeAtLocation(unwrap(expression));
    // Empty checks and machine codes such as ERR_INVALID may also occur on Error.message.
    return type.isStringLiteral() && type.value !== "" && !/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(type.value);
  }
  for (const source of sources) {
    function visit(node: ts.Node): void {
      if (ts.isTypeQueryNode(node) && copyValue(node.exprName)) {
        const type = checker.getTypeFromTypeNode(node);
        if ((type.isUnion() ? type.types : [type]).some(member => member.isStringLiteral())) {
          add("copy-in-type", node, "Use a semantic state type and select wording in presentation.");
        }
      }
      if (ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(node.operatorToken.kind) &&
        ((copyValue(node.left) && (copyValue(node.right) || comparesWording(node.right))) ||
          (copyValue(node.right) && comparesWording(node.left)))) add("copy-in-control", node, "Choose behavior using state, codes or identity instead of wording.");
      if (ts.isSwitchStatement(node) && copyValue(node.expression)) add("copy-in-control", node, "Switch on semantic state instead of a message.");
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        if (["includes", "startsWith", "endsWith", "match", "search"].includes(node.expression.name.text) && copyValue(node.expression.expression)) {
          add("copy-in-control", node, "Message text matching determines behavior.");
        }
        if (node.expression.name.text === "test" && node.arguments.some((argument) => copyValue(argument))) {
          add("copy-in-control", node, "A regular expression classifies message wording.");
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }

  for (const definition of definitions) {
    const { message, symbol, node } = definition;
    const consumers = symbol === undefined ? [message.file] : [...(references.get(symbol) ?? [])].sort();
    definition.message = { ...message, consumers };
    const ownerFeature = feature(message.file);
    if (ownerFeature !== undefined && consumers.some(file => feature(file) !== undefined && feature(file) !== ownerFeature)) {
      add("cross-feature-copy", node, "A feature consumes another feature's copy; choose the common owner or keep contextual wording local.");
    }
    if (symbol !== undefined && consumers.length === 0) add("unused-copy", node, "The message has no source consumer.");
  }
  const inventory = definitions.map(({ message }) => message).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  findings.push(...readerTerminologyFindings(inventory));
  return { inventory,
    findings: findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule)) };
}

/** Check authored display text; dynamic response data and internal names are not inventory text. */
export function readerTerminologyFindings(inventory: readonly UserMessage[]): MessageFinding[] {
  return inventory.filter(({ text }) => hasReaderTerminology(text)).map(({ file, line }) => ({
    rule: "reader-terminology", kind: "violation" as const, file, line,
    detail: "Address the reader directly or name the credential, account or signing identity instead of user/users."
  }));
}

/** The caller supplies its HTML parser so the same inventory works in Node and the repo-check DOM environment. */
export function htmlMessageInventory(
  files: readonly Readonly<{ file: string; content: string }>[],
  parse: (content: string) => Document
): UserMessage[] {
  return files.flatMap(({ file, content }) => {
    const document = parse(content);
    const messages: UserMessage[] = [];
    const add = (text: string): void => {
      const normalized = text.replace(/\s+/g, " ").trim();
      if (!/\p{L}/u.test(normalized)) return;
      messages.push({ file, line: content.slice(0, Math.max(0, content.indexOf(text))).split("\n").length,
        text: normalized, owner: "static page", consumers: [file] });
    };
    const walker = document.createTreeWalker(document.documentElement, 4);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.parentElement?.closest("script,style,code,pre") === null) add(node.nodeValue ?? "");
    }
    for (const element of document.querySelectorAll("[aria-label],[placeholder],[title],[alt]")) {
      for (const attribute of ["aria-label", "placeholder", "title", "alt"]) {
        const text = element.getAttribute(attribute);
        if (text !== null) add(text);
      }
    }
    return messages;
  });
}

/** Join inline HTML text for terminology without changing the general ownership inventory. */
export function htmlReaderTerminologyFindings(
  files: readonly Readonly<{ file: string; content: string }>[], parse: (content: string) => Document
): MessageFinding[] {
  return files.flatMap(({ file, content }) => {
    const document = parse(content);
    const visited = new Set<Element>();
    const findings: MessageFinding[] = [];
    const walker = document.createTreeWalker(document.documentElement, 4);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (!node.nodeValue?.trim() || node.parentElement?.closest("script,style,code,pre") !== null) continue;
      const owner = node.parentElement?.closest("p,button,label,dt,dd,h1,h2,h3,h4,h5,h6,li,legend,summary") ?? node.parentElement;
      if (owner === null || visited.has(owner)) continue;
      visited.add(owner);
      const text = owner.cloneNode(true) as Element;
      text.querySelectorAll("script,style").forEach(element => element.remove());
      text.querySelectorAll("code,pre,br,hr").forEach(element => element.replaceWith(document.createTextNode(" ")));
      text.querySelectorAll("div,p,section,article,ul,ol,li,dl,dt,dd,h1,h2,h3,h4,h5,h6,table,tr,td,blockquote").forEach(element => {
        element.before(document.createTextNode(" "));
        element.after(document.createTextNode(" "));
      });
      if (hasReaderTerminology(text.textContent ?? "")) findings.push({
        file, line: content.slice(0, Math.max(0, content.indexOf(node.nodeValue))).split("\n").length,
        rule: "reader-terminology", kind: "violation",
        detail: "Address the reader directly or name the credential, account or signing identity instead of user/users."
      });
    }
    return findings;
  });
}

export function formatMessageFindings(findings: readonly MessageFinding[], root: string): string[] {
  return findings.map(({ file, line, kind, rule, detail }) => `${relative(root, file)}:${line}: [${kind}:${rule}] ${detail}`);
}

export function inspectApplicationMessages(appRoot: string, staticRoot: string, parseHtml: (content: string) => Document) {
  const config = ts.readConfigFile(resolve(appRoot, "tsconfig.json"), ts.sys.readFile);
  if (config.error !== undefined) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, appRoot);
  if (parsed.errors.length > 0) throw new Error(parsed.errors.map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n")).join("\n"));
  const files = ts.sys.readDirectory(resolve(appRoot, "src"), [".ts", ".tsx", ".js", ".jsx"]);
  const program = ts.createProgram([...new Set([...parsed.fileNames, ...files])], { ...parsed.options, allowJs: true });
  const code = inspectUserMessages(program, files);
  const htmlFiles = readdirSync(staticRoot).filter((name) => name.endsWith(".html")).map((name) => ({
    file: resolve(appRoot, name), content: readFileSync(resolve(staticRoot, name), "utf8")
  }));
  const html = htmlMessageInventory(htmlFiles, parseHtml);
  const inventory = [...code.inventory, ...html].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const findings = [...code.findings, ...readerTerminologyFindings(html), ...htmlReaderTerminologyFindings(htmlFiles, parseHtml)]
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
  return { inventory, findings: findings.filter((finding, index) => findings.findIndex((candidate) =>
    candidate.file === finding.file && candidate.line === finding.line && candidate.rule === finding.rule) === index) };
}
