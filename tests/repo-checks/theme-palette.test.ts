// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { allFiles } from "./source-files";

const root = "/repo/app/src";
const palettePath = `${root}/styles/palette.css`;
const sourceFiles = allFiles(root);
const paintProperty = /^(?:--[\w-]+|color|background(?:Color)?|(?:border|outline)(?:.*Color)?|fill|stroke|boxShadow|textShadow)$/;

function declarations(source: string): Array<{ property: string; value: string }> {
  const element = document.createElement("style");
  element.textContent = source;
  document.head.append(element);
  const result: Array<{ property: string; value: string }> = [];
  function visit(rules: CSSRuleList): void {
    for (const rule of Array.from(rules)) {
      if ("style" in rule) {
        const style = (rule as CSSStyleRule).style;
        for (let index = 0; index < style.length; index++) {
          const property = style[index]!;
          result.push({ property, value: style.getPropertyValue(property) });
        }
      }
      if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules);
    }
  }
  try {
    if (element.sheet === null) throw new Error("Stylesheet could not be parsed");
    visit(element.sheet.cssRules);
    return result;
  } finally { element.remove(); }
}

function paletteReferences(value: string): string[] {
  return [...value.matchAll(/var\(\s*(--color-[\w-]+)/g)].map(match => match[1]!);
}

function literalColors(value: string): string[] {
  // An identity may supply a hue, but the palette must supply both tone axes.
  const remainder = value.replace(/oklch\(var\(--color-[\w-]+\)\s+var\(--color-[\w-]+\)\s+[^()]+\)/g, "")
    .replace(/url\([^)]*\)|"[^"]*"|'[^']*'/g, "")
    .replace(/var\(\s*--[\w-]+\s*,?/g, "");
  const literals = [...remainder.matchAll(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi)].map(match => match[0]);
  const scratch = document.createElement("span").style;
  for (const token of remainder.match(/[a-z][a-z-]*/gi) ?? []) {
    if (/^(?:transparent|currentcolor|inherit|initial|unset|revert|revert-layer)$/i.test(token)) continue;
    scratch.color = "";
    scratch.color = token;
    if (scratch.color !== "") literals.push(token);
  }
  return literals;
}

function inlinePaint(source: string): Array<{ property: string; value: string }> {
  const tree = ts.createSourceFile("source.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const values: Array<{ property: string; value: string }> = [];
  function collect(node: ts.Node, property: string): void {
    if (ts.isStringLiteralLike(node)) values.push({ property, value: node.text });
    else if (ts.isTemplateExpression(node)) values.push({ property, value: node.head.text + node.templateSpans.map(span => `0${span.literal.text}`).join("") });
    else ts.forEachChild(node, child => collect(child, property));
  }
  function visit(node: ts.Node): void {
    if (ts.isPropertyAssignment(node) && paintProperty.test(node.name.getText(tree).replace(/["']/g, ""))) collect(node.initializer, node.name.getText(tree).replace(/["']/g, ""));
    if (ts.isJsxAttribute(node) && paintProperty.test(node.name.getText(tree)) && node.initializer) collect(node.initializer, node.name.getText(tree));
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && paintProperty.test(node.left.name.text)) collect(node.right, node.left.name.text);
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "setProperty") {
      const [property, value] = node.arguments;
      if (property && value && ts.isStringLiteralLike(property) && paintProperty.test(property.text)) collect(value, property.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return values;
}

describe("application palette ownership", () => {
  it("detects literal colors without confusing references, dimensions or computed identity hues", () => {
    for (const value of ["white", "#fff", "1px solid red", "rgb(0 0 0)", "oklch(97.5% 0.035 42deg)", "var(--color-fg, white)"]) expect(literalColors(value).length, value).toBeGreaterThan(0);
    for (const value of ["none", "transparent", "currentColor", "1px solid var(--color-border-soft)", "color-mix(in srgb, var(--color-fg) 20%, transparent)", "oklch(var(--color-identity-lightness) var(--color-identity-chroma) 42deg)"]) expect(literalColors(value), value).toEqual([]);
    expect(inlinePaint('const ref = "#fff"; const style = { color: "red" }; const icon = <svg stroke="blue" />;')).toEqual([{ property: "color", value: "red" }, { property: "stroke", value: "blue" }]);
    expect(inlinePaint('const style = { "--color-fg": "white", "--card-bg": "#fff" };')).toEqual([{ property: "--color-fg", value: "white" }, { property: "--card-bg", value: "#fff" }]);
    expect(declarations("@media (width > 1px) { .future { color: red; } }")).toEqual([{ property: "color", value: "red" }]);
  });

  // This ownership check parses every application stylesheet and TypeScript file.
  it("keeps color values and token declarations in the palette for every application stylesheet and inline paint declaration", () => {
    const tokens = new Set(declarations(readFileSync(palettePath, "utf8")).map(item => item.property).filter(name => name.startsWith("--color-")));
    const violations: string[] = [];
    for (const file of sourceFiles.filter(file => /\.(?:css|tsx?)$/.test(file))) {
      const source = readFileSync(file, "utf8");
      const entries = file.endsWith(".css") ? declarations(source) : inlinePaint(source);
      for (const { property, value } of entries) {
        const location = `${relative(root, file)}: ${property}: ${value}`;
        if (file !== palettePath) {
          if (property.startsWith("--color-")) violations.push(`${location}: palette token declared outside palette`);
          if (literalColors(value).length > 0) violations.push(`${location}: color value bypasses palette`);
        }
        for (const reference of paletteReferences(value)) if (!tokens.has(reference)) violations.push(`${location}: undefined ${reference}`);
      }
    }
    expect(violations).toEqual([]);
  }, 15_000);
});
