import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { allFiles } from "./source-files";

// These owners render content choices or specialized input/presentation primitives.
// Commands use SymbolButton; chevron disclosures use DisclosureButton.
const informationTooltipOwner = "features/workspace/InformationTooltip.tsx:InformationTooltip";
const nativeOwners = new Map([
  ["ui/AdmittedButton.tsx:AdmittedButton", "admission primitive"],
  ["ui/DisclosureButton.tsx:DisclosureButton", "unboxed content disclosure"],
  ["ui/OpaqueIdentifier.tsx:OpaqueIdentifier", "text-owned identifier disclosure"],
  ["ui/CopyValueButton.tsx:CopyValueButton", "compact copy control with live feedback"],
  ["ui/DetailCard.tsx:DetailCardReference", "compact card identity inspection control"],
  ["ui/ThemeToggle.tsx:ThemeToggle", "theme preference"],
  ["ui/PreferenceControlDock.tsx:PreferenceControlDock", "About dialog trigger"],
  ["features/workspace/WorkspaceColumnNavigationControl.tsx:WorkspaceColumnNavigationControl", "navigation preference"],
  ["features/workspace/InteractiveCard.tsx:InteractiveCard", "card activation hit area"],
  [informationTooltipOwner, "inline information popover"],
  ["features/workspace/result-presentation/ResultPresentation.tsx:ResultPreview", "result representation tabs"],
  ["features/workspace/result-presentation/SmilesBrowserTools.tsx:SmilesCandidateOccurrence", "molecule content choice"]
]);

const disclosureButtonOwners = new Set([
  "ui/DisclosureRegion.tsx:DisclosureRegion",
  "features/workspace/ProgressiveText.tsx:ProgressiveText",
  // Usage expires after inactivity and intentionally has no close chevron.
  "features/workspace/ProjectUsage.tsx:ProjectUsage"
]);

function owner(node: ts.Node): string {
  for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
    if ((ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent)) && parent.name !== undefined) {
      return parent.name.text;
    }
  }
  return "";
}

function finalAttribute(node: ts.JsxOpeningLikeElement, name: string): ts.JsxAttribute | undefined {
  for (const attr of [...node.attributes.properties].reverse()) {
    if (ts.isJsxSpreadAttribute(attr)) return undefined;
    if (attr.name.getText() === name) return attr;
  }
  return undefined;
}

function declaredValue(attr: ts.JsxAttribute | undefined): ts.Node | undefined {
  const value = attr?.initializer;
  if (value === undefined) return undefined;
  let expression: ts.Node | undefined = ts.isJsxExpression(value) ? value.expression : value;
  while (expression !== undefined && ts.isParenthesizedExpression(expression)) expression = expression.expression;
  return expression;
}

function nonemptyDeclaration(attr: ts.JsxAttribute | undefined): boolean {
  const expression = declaredValue(attr);
  if (expression === undefined) return false;
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return expression.text.trim() !== "";
  return expression.kind !== ts.SyntaxKind.NullKeyword && expression.kind !== ts.SyntaxKind.FalseKeyword &&
    expression.kind !== ts.SyntaxKind.TrueKeyword && !ts.isNumericLiteral(expression) &&
    !(ts.isIdentifier(expression) && expression.text === "undefined");
}

function expansionStateDeclared(attr: ts.JsxAttribute | undefined): boolean {
  if (attr === undefined) return false;
  if (attr.initializer === undefined) return true;
  const value = declaredValue(attr);
  if (value === undefined) return false;
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text === "true" || value.text === "false";
  return value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword || nonemptyDeclaration(attr);
}

function containsWordLabel(node: ts.Node | undefined): boolean {
  if (node === undefined) return false;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) {
    return /[\p{L}\p{N}]/u.test(node.text);
  }
  if (ts.isJsxExpression(node)) return containsWordLabel(node.expression);
  if (ts.isParenthesizedExpression(node)) return containsWordLabel(node.expression);
  if (ts.isConditionalExpression(node)) return containsWordLabel(node.whenTrue) || containsWordLabel(node.whenFalse);
  if (ts.isJsxElement(node) || ts.isJsxFragment(node)) return node.children.some(containsWordLabel);
  return false;
}

function disclosureButtonViolations(source: string, file: string): string[] {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const directNames = new Set<string>();
  const namespaceNames = new Set<string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const binding of bindings.elements) {
        if ((binding.propertyName?.text ?? binding.name.text) ===
            "DisclosureButton") directNames.add(binding.name.text);
      }
    } else if (bindings !== undefined && ts.isNamespaceImport(bindings)) {
      namespaceNames.add(bindings.name.text);
    }
  }
  const issues: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      const isDisclosureButton = directNames.has(tag) ||
        [...namespaceNames].some(name => tag === `${name}.DisclosureButton`);
      const identity = `${file}:${owner(node)}`;
      if (isDisclosureButton && !disclosureButtonOwners.has(identity)) {
        issues.push(
          `${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ` +
          "Use DisclosureRegion unless this component owns a reviewed disclosure lifecycle."
        );
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return issues;
}

function violations(source: string, file: string, counts?: Map<string, number>): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Map<string, string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const binding of bindings.elements) names.set(binding.name.text, binding.propertyName?.text ?? binding.name.text);
    }
  }
  const issues: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      const component = names.get(tag) ?? tag.split(".").at(-1)!;
      const identity = `${file}:${owner(node)}`;
      const report = (message: string) => issues.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${message}`);
      if (tag === "button") {
        if (nativeOwners.has(identity)) counts?.set(identity, (counts.get(identity) ?? 0) + 1);
        if (!nativeOwners.has(identity)) report("Use SymbolButton for workspace actions; native buttons belong to reviewed primitives.");
        if (identity === informationTooltipOwner) {
          if (!nonemptyDeclaration(finalAttribute(node, "aria-label")) ||
              !nonemptyDeclaration(finalAttribute(node, "aria-describedby"))) {
            report("Information controls must declare an accessible name and their descriptive tooltip after spreads.");
          }
        } else if (identity !== "ui/AdmittedButton.tsx:AdmittedButton" && !nonemptyDeclaration(finalAttribute(node, "title"))) {
          report("Declare a nonempty tooltip after spreads on this native control.");
        }
        if (identity === "ui/DisclosureButton.tsx:DisclosureButton" && ts.isJsxOpeningElement(node) && containsWordLabel(node.parent)) {
          report("Disclosures display a chevron; their contextual name belongs in the accessible label and tooltip.");
        }
        if ((identity === "ui/DisclosureButton.tsx:DisclosureButton" || identity === "ui/OpaqueIdentifier.tsx:OpaqueIdentifier") &&
          (!expansionStateDeclared(finalAttribute(node, "aria-expanded")) || !nonemptyDeclaration(finalAttribute(node, "aria-controls")))) {
          report("Disclosures must declare their expansion state and controlled content.");
        }
        if (identity === "ui/OpaqueIdentifier.tsx:OpaqueIdentifier" && !nonemptyDeclaration(finalAttribute(node, "aria-label"))) {
          report("Identifier disclosures must declare their accessible value.");
        }
        if (identity.endsWith(":ResultPreview") && finalAttribute(node, "role")?.initializer?.getText() !== '"tab"') {
          report("Only result tabs are native buttons in ResultPreview.");
        }
      }
      if (component === "AdmittedButton" && identity !== "ui/SymbolButton.tsx:SymbolButton") {
        report("Use SymbolButton rather than bypassing its icon, accessible name, and tooltip.");
      }
      if (component === "SymbolButton" && finalAttribute(node, "aria-expanded") !== undefined) {
        report("Use DisclosureButton for content disclosure.");
      }
      if (component === "SymbolButton" || component === "DisclosureButton") {
        // The compiler checks required props through spreads. Direct declarations
        // must not erase the label/tooltip contract with a known empty value.
        for (const attr of node.attributes.properties) {
          if (!ts.isJsxAttribute(attr)) continue;
          const name = attr.name.getText();
          if ((name === "label" || name === "contentId" || name === "tooltip" || name === "symbol") && !nonemptyDeclaration(attr)) report(`Do not provide an empty ${name}.`);
          if (name === "symbol" && containsWordLabel(attr.initializer)) {
            report("The symbol must be an icon, not a visible word label.");
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return issues;
}

describe("workspace action presentation policy", () => {
  it("rejects raw actions and aliases that bypass shared presentation", () => {
    for (const source of [
      '<button title="Save">Save</button>',
      'import { AdmittedButton as Action } from "./AdmittedButton"; const x = <Action>Save</Action>;'
    ]) expect(violations(source, "features/workspace/Example.tsx").length).toBeGreaterThan(0);
  });

  it.each(['label=""', 'tooltip="  "', 'tooltip={undefined}', 'tooltip={null}', 'symbol=""', 'symbol={null}', 'symbol={undefined}', 'symbol={false}', 'symbol="Save"', 'symbol={"Save"}', 'symbol={<span>Save</span>}', 'symbol={busy ? "Saving" : "Save"}'])(
    "rejects a known broken shared action declaration: %s", attribute => {
      expect(violations(`<SymbolButton ${attribute} />`, "features/workspace/Example.tsx").length).toBeGreaterThan(0);
    }
  );

  it("requires native tooltips and does not exempt other actions in a tab owner", () => {
    const file = "features/workspace/result-presentation/ResultPresentation.tsx";
    expect(violations('function ResultPreview() { return <button role="tab">Text</button>; }', file)).not.toEqual([]);
    expect(violations('function ResultPreview() { return <button title="Save">Save</button>; }', file)).not.toEqual([]);
    expect(violations('function ResultPreview() { return <button role="tab" title="Text">Text</button>; }', file)).toEqual([]);
    expect(violations('function Other() { return <button title="Save">Save</button>; }', file)).not.toEqual([]);
  });

  it("requires named custom help only in its shared information primitive", () => {
    const file = "features/workspace/InformationTooltip.tsx";
    const attributes = ['aria-label="About Projects"', 'aria-describedby="projects-help"'];
    const source = `function InformationTooltip() { return <button ${attributes.join(" ")}><svg /></button>; }`;
    expect(violations(source, file)).toEqual([]);
    for (const attribute of attributes) {
      expect(violations(source.replace(attribute, ""), file)).not.toEqual([]);
      expect(violations(source.replace(attribute, attribute.replace(/=".*"/, '=" "')), file)).not.toEqual([]);
    }
    expect(violations(source.replace("function InformationTooltip", "function Other"), file)).not.toEqual([]);
    expect(violations(source, "features/workspace/Example.tsx")).not.toEqual([]);
  });

  it("permits content disclosures only through the shared semantic primitive", () => {
    const file = "ui/DisclosureButton.tsx";
    expect(violations('<SymbolButton label="Details" symbol="↓" aria-expanded={false} />', "features/workspace/Example.tsx")).not.toEqual([]);
    expect(violations('function DisclosureButton() { return <button title="Details">Details</button>; }', file)).not.toEqual([]);
    expect(violations('function DisclosureButton() { return <button title="Details" aria-expanded={false} aria-controls="facts"><svg /></button>; }', file)).toEqual([]);
    expect(violations('<DisclosureButton label="Details" contentId="facts" expanded={false} action="expand" onClick={toggle} />', "features/workspace/Example.tsx")).toEqual([]);
    expect(violations('function DisclosureButton() { return <button title="Details" aria-expanded={false} aria-controls="facts"><span>Details</span></button>; }', file)).not.toEqual([]);
    expect(violations('<DisclosureButton label="" />', "features/workspace/Example.tsx")).not.toEqual([]);
    expect(violations('<DisclosureButton contentId="" />', "features/workspace/Example.tsx")).not.toEqual([]);
  });

  it("limits text disclosures to their reviewed owner and semantic declarations", () => {
    const file = "ui/OpaqueIdentifier.tsx";
    const attributes = ['title="Reference"', 'aria-label="Reference: value"', 'aria-expanded={false}', 'aria-controls="value"'];
    const source = `function OpaqueIdentifier() { return <button ${attributes.join(" ")}><code>value</code></button>; }`;
    expect(violations(source, file)).toEqual([]);
    for (const attribute of attributes) {
      expect(violations(source.replace(attribute, ""), file).length).toBeGreaterThan(0);
    }
    for (const attribute of ["title", "aria-label", "aria-controls"]) {
      const declaration = attributes.find(item => item.startsWith(`${attribute}=`))!;
      expect(violations(source.replace(declaration, `${attribute}=" "`), file).length).toBeGreaterThan(0);
      expect(violations(source.replace(declaration, `${attribute}={undefined}`), file).length).toBeGreaterThan(0);
    }
    expect(violations(source.replace("function OpaqueIdentifier", "function Other"), file).length).toBeGreaterThan(0);
    expect(violations(source, "features/workspace/Example.tsx").length).toBeGreaterThan(0);
    for (const [path, name] of [[file, "OpaqueIdentifier"], ["ui/DisclosureButton.tsx", "DisclosureButton"]]) {
      const disclosure = `function ${name}() { return <button title="Reference" aria-label="Reference" aria-controls="value" aria-expanded={false}><svg /></button>; }`;
      for (const state of ["undefined", "null", '""', '"unknown"', "123"]) {
        expect(violations(disclosure.replace("{false}", `{${state}}`), path!).length).toBeGreaterThan(0);
      }
      for (const state of ["false", "true", '"false"', '"true"']) {
        expect(violations(disclosure.replace("{false}", `{${state}}`), path!)).toEqual([]);
      }
    }
  });

  it("keeps direct disclosure controls under reviewed owners across the application", () => {
    expect(disclosureButtonViolations(
      'import { DisclosureButton as Toggle } from "./DisclosureButton"; ' +
      'function ResultDetails() { return <Toggle label="Details" />; }',
      "features/result-details/ResultDetails.tsx"
    )).not.toEqual([]);
    expect(disclosureButtonViolations(
      'import * as controls from "./DisclosureButton"; ' +
      'function ResultDetails() { return <controls.DisclosureButton label="Details" />; }',
      "features/result-details/ResultDetails.tsx"
    )).not.toEqual([]);
    expect(disclosureButtonViolations(
      'import { DisclosureButton } from "./DisclosureButton"; ' +
      'function DisclosureRegion() { return <DisclosureButton label="Details" />; }',
      "ui/DisclosureRegion.tsx"
    )).toEqual([]);

    const timedUsage = 'import { DisclosureButton } from "./DisclosureButton"; ' +
      'function ProjectUsage() { return <DisclosureButton label="Usage" />; }';
    expect(disclosureButtonViolations(timedUsage, "features/workspace/ProjectUsage.tsx")).toEqual([]);
    expect(disclosureButtonViolations(timedUsage, "features/workspace/OtherUsage.tsx")).not.toEqual([]);

    const root = join(process.cwd(), "src");
    const files = allFiles(root).filter(file => file.endsWith(".tsx"));
    expect(files.flatMap(file => disclosureButtonViolations(
      readFileSync(file, "utf8"),
      relative(root, file)
    ))).toEqual([]);
  });

  it("requires shared action and disclosure presentation with tooltips throughout the workspace", () => {
    const root = join(process.cwd(), "src");
    const files = ["features/workspace", "ui"].flatMap(dir => allFiles(join(root, dir))).filter(file => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap(file => violations(readFileSync(file, "utf8"), relative(root, file)))).toEqual([]);
  });

  it("keeps the exact native-control count for every reviewed primitive", () => {
    const root = join(process.cwd(), "src");
    const files = ["features/workspace", "ui"].flatMap(dir => allFiles(join(root, dir))).filter(file => file.endsWith(".tsx"));
    const counts = new Map<string, number>();
    for (const file of files) violations(readFileSync(file, "utf8"), relative(root, file), counts);
    // Molecule rows have distinct selection and group-disclosure actions.
    // An approved owner is not permission to add more native actions there.
    expect(counts).toEqual(new Map([...nativeOwners.keys()].map(key => [key,
      key.endsWith(":ResultPreview") || key.endsWith(":SmilesCandidateOccurrence") ? 2 : 1
    ])));
  });
});
