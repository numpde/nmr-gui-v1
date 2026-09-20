import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { DescriptionFieldProps } from "../../src/ui/DescriptionField";
import { allFiles } from "./workspace-architecture/inspection";

const nonTextInputTypes = new Set([
  "button", "checkbox", "color", "date", "datetime-local", "file", "hidden",
  "image", "month", "radio", "range", "reset", "submit", "time", "week"
]);

// A later spread can replace any earlier attribute, including an exemption.
function finalAttribute(attributes: ts.JsxAttributes, name: string): ts.JsxAttribute | undefined {
  for (const attribute of [...attributes.properties].reverse()) {
    if (ts.isJsxSpreadAttribute(attribute)) return undefined;
    if (attribute.name.getText() === name) return attribute;
  }
  return undefined;
}

function attributeValue(attribute: ts.JsxAttribute | undefined): ts.Expression | undefined {
  const value = attribute?.initializer;
  let expression = value !== undefined && ts.isJsxExpression(value) ? value.expression : value;
  while (expression !== undefined && ts.isParenthesizedExpression(expression)) expression = expression.expression;
  return expression;
}

// This checks declarations and known empty values, not the meaning or runtime
// value of arbitrary expressions. Shared field props must require their hints.
function declaresHint(attribute: ts.JsxAttribute | undefined): boolean {
  const value = attributeValue(attribute);
  if (value === undefined) return false;
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text.trim() !== "";
  return !ts.isNumericLiteral(value) && value.kind !== ts.SyntaxKind.NullKeyword &&
    value.kind !== ts.SyntaxKind.TrueKeyword && value.kind !== ts.SyntaxKind.FalseKeyword &&
    !(ts.isIdentifier(value) && value.text === "undefined");
}

function missingHintLines(source: string, filename = "fixture.tsx"): number[] {
  const tree = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines: number[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree);
      const readOnly = finalAttribute(node.attributes, "readOnly");
      const alwaysReadOnly = readOnly !== undefined && (readOnly.initializer === undefined ||
        attributeValue(readOnly)?.kind === ts.SyntaxKind.TrueKeyword);
      const type = attributeValue(finalAttribute(node.attributes, "type"));
      const nonTextInput = tag === "input" && type !== undefined && (ts.isStringLiteral(type) || ts.isNoSubstitutionTemplateLiteral(type)) &&
        nonTextInputTypes.has(type.text.toLowerCase());
      if ((tag === "input" || tag === "textarea") && !alwaysReadOnly && !nonTextInput &&
        !declaresHint(finalAttribute(node.attributes, "placeholder"))) {
        lines.push(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return lines;
}

describe("text-entry hint policy", () => {
  it("requires callers of the shared description field to supply its hint", () => {
    expectTypeOf<DescriptionFieldProps>().toMatchTypeOf<{ placeholder: string }>();
  });

  it.each([
    '<textarea placeholder="Describe the upload" />',
    '<input type="search" placeholder={SEARCH_HINT} />',
    '<textarea readOnly />',
    '<textarea readOnly={true} />',
    '<input type="checkbox" />',
    '<input type="file" />',
    '<input type="hidden" />',
    '<select><option>Choose a project</option></select>',
    '<textarea {...props} placeholder="Description" />',
    '<textarea {...props} readOnly />',
    '<input {...props} type="radio" />'
  ])("accepts an explicit hint or non-entry control: %s", source => {
    expect(missingHintLines(source)).toEqual([]);
  });

  it.each([
    '<textarea />', '<input />', '<input type="text" />', '<input type="number" />',
    '<input type={kind} />', '<textarea disabled />', '<textarea readOnly={busy} />',
    '<textarea placeholder />', '<textarea placeholder="  " />',
    '<textarea placeholder={""} />', '<textarea placeholder={``} />',
    '<textarea placeholder={("")} />', '<textarea placeholder={(undefined)} />',
    '<textarea placeholder={undefined} />', '<textarea placeholder={null} />',
    '<textarea placeholder={false} />', '<textarea {...props} />',
    '<textarea placeholder="Description" {...props} />',
    '<textarea readOnly {...props} />', '<input type="checkbox" {...props} />'
  ])("rejects an editable field without an assured declaration: %s", source => {
    expect(missingHintLines(source)).toEqual([1]);
  });

  it("requires hint declarations on production editable text-entry controls", () => {
    const root = join(process.cwd(), "src");
    const files = allFiles(root).filter(file => file.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap(file => missingHintLines(readFileSync(file, "utf8"), file)
      .map(line => `${relative(root, file)}:${line}: declare a nonempty placeholder after spreads on this editable text-entry control.`));
    expect(violations).toEqual([]);
  });
});
