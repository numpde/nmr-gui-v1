import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { allFiles } from "./source-files";

const suggestionOwner = "features/workspace/ColumnFilter.tsx";

// Dynamic suggestion dropdowns share one behavior owner. This does not claim
// to evaluate arbitrary JSX conditions or govern static selects/action menus.
function suggestionImports(source: string): string[] {
  const tree = ts.createSourceFile("fixture.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const imports: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isStringLiteral(node) && /^@base-ui\/react\/(?:autocomplete|combobox)(?:\/|$)/.test(node.text)) {
      imports.push(node.text);
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === "@base-ui/react") {
      const bindings = node.importClause?.namedBindings;
      if (bindings !== undefined && (ts.isNamespaceImport(bindings) || bindings.elements.some(
        item => ["Autocomplete", "Combobox"].includes(item.propertyName?.text ?? item.name.text)
      ))) imports.push(node.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === "@base-ui/react") {
      const bindings = node.exportClause;
      if (bindings === undefined || ts.isNamespaceExport(bindings) || bindings.elements.some(
        item => ["Autocomplete", "Combobox"].includes(item.propertyName?.text ?? item.name.text)
      )) imports.push(node.moduleSpecifier.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return imports;
}

describe("dynamic suggestion dropdown contract", () => {
  it("routes production autocomplete implementations through the shared tested owner", () => {
    const root = join(process.cwd(), "src");
    const owners = allFiles(root).filter(file => /\.[jt]sx?$/.test(file))
      .filter(file => suggestionImports(readFileSync(file, "utf8")).length > 0)
      .map(file => relative(root, file));
    expect(owners).toEqual([suggestionOwner]);
  });

  it.each([
    'import { Autocomplete as Choices } from "@base-ui/react/autocomplete";',
    'import { Combobox } from "@base-ui/react/combobox";',
    'import { Autocomplete as Choices } from "@base-ui/react";',
    'import * as BaseUI from "@base-ui/react";',
    'export { Autocomplete } from "@base-ui/react/autocomplete";',
    'export { Combobox as Choices } from "@base-ui/react";'
  ])("recognizes suggestion capability imports: %s", source => {
    expect(suggestionImports(source).length).toBeGreaterThan(0);
  });

  it("leaves dialogs, menus and native static choices outside the suggestion policy", () => {
    expect(suggestionImports('import { Dialog, Menu } from "@base-ui/react";')).toEqual([]);
    expect(suggestionImports('export const choice=<select><option>One</option></select>;')).toEqual([]);
  });
});
