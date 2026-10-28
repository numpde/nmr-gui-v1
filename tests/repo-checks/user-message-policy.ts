import { readFileSync, readdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";

const contentNames = /^(?:messages?|text|labels?|title|heading|caption|description|hints?|summary|notice|placeholder|prompt|alt|aria-label|disabledReason|[a-zA-Z]+(?:Label|Message|Hint|Title|Description))$/;
const copyName = /(?:MESSAGES?|HINTS?|LABELS?|COPY|TEXT|NOTICES?|INSTRUCTIONS)$|(?:Messages?|Hints?|Labels?|Notices?|Instructions)$|^(?:messages?|hints?|labels?|text|notices?|instructions)$/;
const sharedOwner = /(?:^|\/)(?:ui|api)\/|(?:hints|presentation|display|view)\.[cm]?[jt]sx?$/;
const outcomeOwner = /(?:workflow|coordinator|controller|panel-model)\.[cm]?[jt]s$/;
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
  context: string;
  displayWhen: string;
  evidence: string;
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

function documentation(node: ts.Node): string {
  const source = node.getSourceFile();
  const parts: string[] = [];
  for (let parent: ts.Node | undefined = node; parent !== undefined && !ts.isSourceFile(parent); parent = parent.parent) {
    for (const range of ts.getLeadingCommentRanges(source.text, parent.getFullStart()) ?? []) {
      parts.push(source.text.slice(range.pos, range.end));
    }
    if (ts.isStatement(parent) && !ts.isReturnStatement(parent) && !ts.isBlock(parent)) break;
  }
  return parts.join("\n");
}

function tag(comments: string, name: string): string {
  return new RegExp(`@${name}\\s+([^\\n*]+)`).exec(comments)?.[1]?.trim() ?? "";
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
      if ((ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) && !visibleLiteral(node, checker) &&
        supplementaryReaderCopy(node, checker) && hasReaderTerminology(literalText(node))) {
        add("reader-terminology", node, "Address the reader directly or name the credential, account or signing identity instead of user/users.");
      }
      if (visibleLiteral(node, checker)) {
        const text = literalText(node);
        if (/[\p{L}]/u.test(text)) {
          const owner = ownerNode(node);
          const name = (ts.isVariableDeclaration(owner) || ts.isFunctionDeclaration(owner) ||
            ts.isMethodDeclaration(owner) || ts.isPropertyDeclaration(owner)) ? owner.name : undefined;
          const comments = documentation(node);
          const copyOwner = (ts.isVariableDeclaration(owner) &&
            (copyName.test(owner.name.getText()) || (owner.initializer !== undefined &&
              (ts.isStringLiteralLike(unwrap(owner.initializer)) || ts.isTemplateExpression(unwrap(owner.initializer)))))) ||
            ((ts.isFunctionDeclaration(owner) || ts.isMethodDeclaration(owner)) && /message|label|hint|reason/i.test(name?.getText() ?? ""));
          const sourceSpan = definitionSource(node);
          definitions.push({ node,
            symbol: name === undefined || !copyOwner ? undefined : symbolFor(checker, name),
            message: { file: source.fileName,
              line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
              text, owner: name?.getText() ?? "inline", consumers: [],
              context: tag(comments, "messageContext"), displayWhen: tag(comments, "displayWhen"),
              evidence: tag(comments, "evidence"), ...(sourceSpan === undefined ? {} : { source: sourceSpan }) } });
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }

  const copySymbols = new Set(definitions.flatMap(({ symbol }) => symbol === undefined ? [] : [symbol]));
  const authoredProperties = new Set(definitions.flatMap(({ node }) => {
    if (!ts.isPropertyAssignment(node.parent)) return [];
    const symbol = symbolFor(checker, node.parent.name);
    return symbol === undefined ? [] : [symbol];
  }));
  const knownTexts = new Set(definitions.map(({ message }) => message.text));
  function copyValue(expression: ts.Expression, seen = new Set<ts.Symbol>()): boolean {
    expression = unwrap(expression);
    if (messageFields.test(propertyName(expression) ?? "")) return true;
    const propertySymbol = symbolFor(checker, expression);
    if (propertySymbol !== undefined && authoredProperties.has(propertySymbol)) return true;
    if (!ts.isIdentifier(expression)) return false;
    const symbol = symbolFor(checker, expression);
    if (symbol === undefined || seen.has(symbol)) return false;
    if (copySymbols.has(symbol) && copyName.test(expression.text)) return true;
    seen.add(symbol);
    const declaration = symbol.valueDeclaration;
    if (declaration !== undefined && ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
      return copyValue(declaration.initializer, seen);
    }
    if (declaration !== undefined && ts.isBindingElement(declaration)) return messageFields.test(declaration.propertyName?.getText() ?? declaration.name.getText());
    return false;
  }
  function prose(expression: ts.Expression): boolean {
    expression = unwrap(expression);
    const type = checker.getTypeAtLocation(expression);
    return type.isStringLiteral() && (/\s|^[A-Z][a-z]+[.!]?$/.test(type.value.trim()) || knownTexts.has(type.value));
  }
  for (const source of sources) {
    function visit(node: ts.Node): void {
      if (ts.isTypeQueryNode(node)) {
        const type = checker.getTypeFromTypeNode(node);
        const types = type.isUnion() ? type.types : [type];
        const symbol = symbolFor(checker, node.exprName);
        const namedCopy = copyName.test(node.exprName.getText()) || (symbol !== undefined && copyName.test(symbol.name));
        if (types.some((member) => member.isStringLiteral() &&
          (/\s/.test(member.value.trim()) || namedCopy))) add("copy-in-type", node, "Use a semantic state type; select wording in presentation.");
      }
      if (ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal) && /\s/.test(node.literal.text.trim())) {
        add("copy-in-type", node, "Natural-language wording is used as literal type vocabulary.");
      }
      if (ts.isBinaryExpression(node) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken,
        ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(node.operatorToken.kind) &&
        ((copyValue(node.left) && (copyValue(node.right) || prose(node.right))) ||
          (copyValue(node.right) && prose(node.left)))) add("copy-in-control", node, "Choose behavior using state, codes or identity instead of wording.");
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
    const external = consumers.filter((file) => file !== message.file);
    if (external.length > 0 && !sharedOwner.test(message.file) && !outcomeOwner.test(message.file)) {
      add("shared-copy-owner", node, "Shared copy belongs in a feature-owned hints/presentation module or shared UI owner.");
    }
    if (external.some((file) => feature(file) !== undefined && feature(message.file) !== undefined && feature(file) !== feature(message.file))) {
      add("cross-feature-copy", node, "A feature consumes another feature's copy; choose the common owner or keep contextual wording local.");
    }
    if (external.length === 1 && consumers.length === 1 && sharedOwner.test(message.file) &&
      definitions.filter((item) => item.message.file === message.file).length === 1) {
      add("single-use-copy-owner", node, "This isolated one-use message belongs beside its rendering component.");
    }
    if (symbol !== undefined && consumers.length === 0) add("unused-copy", node, "The message has no source consumer.");
  }
  const inventory = definitions.map(({ message }) => message).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  findings.push(...duplicateMessageFindings(inventory), ...explanationContextFindings(inventory), ...readerTerminologyFindings(inventory));
  return { inventory,
    findings: findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule)) };
}

export function duplicateMessageFindings(inventory: readonly UserMessage[]): MessageFinding[] {
  const duplicates = new Map<string, UserMessage[]>();
  for (const message of inventory) {
    const key = `${message.text}\0${message.context}`;
    const group = duplicates.get(key) ?? [];
    group.push(message);
    duplicates.set(key, group);
  }
  return [...duplicates.values()].filter((group) => new Set(group.map(({ file }) => file)).size > 1)
    .map((group) => ({ rule: "duplicate-copy", kind: "review" as const, file: group[0]!.file, line: group[0]!.line,
      detail: `Repeated wording has multiple definitions: ${group.map(({ file, line }) => `${file}:${line}`).join(", ")}. Share its owner, or record distinct @messageContext values if meanings differ.` }));
}

/** Check authored display text; dynamic response data and internal names are not inventory text. */
export function readerTerminologyFindings(inventory: readonly UserMessage[]): MessageFinding[] {
  return inventory.filter(({ text }) => hasReaderTerminology(text)).map(({ file, line }) => ({
    rule: "reader-terminology", kind: "violation" as const, file, line,
    detail: "Address the reader directly or name the credential, account or signing identity instead of user/users."
  }));
}

export function explanationContextFindings(inventory: readonly UserMessage[]): MessageFinding[] {
  // A conservative review trigger for substantive explanations, not a judgment about their truth.
  return inventory.filter((message) => message.text.split(/\s+/).length >= 24 &&
    (message.displayWhen === "" || message.evidence === "")).map(({ file, line }) => ({
      rule: "explanation-context", kind: "review" as const, file, line,
      detail: "Record @displayWhen and @evidence for this substantive explanation."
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
    const commentsFor = (element: Element | null): string => {
      for (let current = element; current !== null; current = current.parentElement) {
        if (["HTML", "HEAD", "BODY"].includes(current.tagName)) return "";
        let previous = current.previousSibling;
        while (previous?.nodeType === 3 && previous.nodeValue?.trim() === "") previous = previous.previousSibling;
        if (previous?.nodeType === 8) return previous.nodeValue ?? "";
      }
      return "";
    };
    const add = (text: string, element: Element | null): void => {
      const normalized = text.replace(/\s+/g, " ").trim();
      if (!/\p{L}/u.test(normalized)) return;
      const comments = commentsFor(element);
      messages.push({ file, line: content.slice(0, Math.max(0, content.indexOf(text))).split("\n").length,
        text: normalized, owner: "static page", consumers: [file], context: tag(comments, "messageContext"),
        displayWhen: tag(comments, "displayWhen"), evidence: tag(comments, "evidence") });
    };
    const walker = document.createTreeWalker(document.documentElement, 4);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.parentElement?.closest("script,style,code,pre") === null) add(node.nodeValue ?? "", node.parentElement);
    }
    for (const element of document.querySelectorAll("[aria-label],[placeholder],[title],[alt]")) {
      for (const attribute of ["aria-label", "placeholder", "title", "alt"]) {
        const text = element.getAttribute(attribute);
        if (text !== null) add(text, element);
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
  const findings = [...code.findings.filter(({ rule }) => rule !== "duplicate-copy" && rule !== "explanation-context"),
    ...duplicateMessageFindings(inventory), ...explanationContextFindings(inventory), ...readerTerminologyFindings(inventory), ...htmlReaderTerminologyFindings(htmlFiles, parseHtml)]
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
  return { inventory, findings: findings.filter((finding, index) => findings.findIndex((candidate) =>
    candidate.file === finding.file && candidate.line === finding.line && candidate.rule === finding.rule) === index) };
}
