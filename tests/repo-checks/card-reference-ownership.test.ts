import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { allFiles } from "./source-files";

const cards = new Set(["DetailCard", "InteractiveCard", "JobMembershipCard", "DetailSummary", "JobDetailsCards"]);

function violations(source: string): string[] {
  const tree = ts.createSourceFile("page.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const imports = new Map<string, string>();
  const namespaces = new Set<string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) for (const item of bindings.elements) {
      imports.set(item.name.text, item.propertyName?.text ?? item.name.text);
    }
  }
  const name = (node: ts.JsxOpeningLikeElement) => {
    const tag = node.tagName.getText(tree);
    return imports.get(tag) ?? (namespaces.has(tag.split(".")[0]!) ? tag.split(".").at(-1)! : tag);
  };
  const issues: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const component = name(node);
      if (/^[a-z]/.test(component)) {
        const classes = node.attributes.properties.find((item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === "className");
        const inspectClass = (part: ts.Node): void => {
          if ((ts.isStringLiteral(part) || ts.isNoSubstitutionTemplateLiteral(part) || ts.isTemplateHead(part) || ts.isTemplateMiddle(part) || ts.isTemplateTail(part)) && part.text.split(/\s+/).includes("detail-card")) issues.push("Use the shared card instead of raw detail-card markup");
          ts.forEachChild(part, inspectClass);
        };
        if (classes) inspectClass(classes);
      }
      if (cards.has(component)) {
        const reference = node.attributes.properties.find((item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === "reference");
        const value = reference?.initializer?.getText(tree);
        if (value === undefined || value === "{undefined}") issues.push(`${component}: declare reference data or explicit null`);
        if (component === "DetailCard" && value !== undefined && value !== "{null}") {
          let header = false;
          const findHeader = (child: ts.Node): void => {
            if (child !== node.parent && ts.isJsxElement(child) && cards.has(name(child.openingElement))) return;
            if (ts.isJsxOpeningElement(child) && name(child) === "DetailCardHeader") header = true;
            ts.forEachChild(child, findHeader);
          };
          if (ts.isJsxOpeningElement(node) && ts.isJsxElement(node.parent)) node.parent.children.forEach(findHeader);
          if (!header) issues.push("DetailCard: entity references require the shared header");
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return issues;
}

describe("card identity declarations on every page", () => {
  it("rejects an omitted reference or header on an otherwise unknown future page", () => {
    expect(violations('<InteractiveCard heading="Future" />')).toEqual(["InteractiveCard: declare reference data or explicit null"]);
    expect(violations('<article className="detail-card">Future page</article>')).toEqual(["Use the shared card instead of raw detail-card markup"]);
    expect(violations('<article className={`detail-card ${state}`}>Future page</article>')).toEqual(["Use the shared card instead of raw detail-card markup"]);
    expect(violations('<DetailCard reference={entity}><p>Future page</p></DetailCard>')).toEqual(["DetailCard: entity references require the shared header"]);
    expect(violations('<DetailCard reference={entity}><DetailCard reference={other}><DetailCardHeader>Child</DetailCardHeader></DetailCard></DetailCard>')).toEqual(["DetailCard: entity references require the shared header"]);
  });

  it("recognizes aliases and permits truthful unassigned cards", () => {
    expect(violations('import { InteractiveCard as Card } from "./InteractiveCard"; const x = <Card />;')).toEqual(["InteractiveCard: declare reference data or explicit null"]);
    expect(violations('import * as UI from "./cards"; const x = <UI.InteractiveCard />;')).toEqual(["InteractiveCard: declare reference data or explicit null"]);
    expect(violations('<DetailCard reference={null}><p>Unassigned</p></DetailCard>')).toEqual([]);
    expect(violations('<DetailCard reference={entity}><DetailCardHeader>Entity</DetailCardHeader></DetailCard>')).toEqual([]);
  });

  it("checks every source file, without a page or route inventory", () => {
    const failures = allFiles("src").filter(file => file.endsWith(".tsx"))
      .flatMap(file => violations(readFileSync(file, "utf8")).map(issue => `${file}: ${issue}`));
    expect(failures).toEqual([]);
  });
});
