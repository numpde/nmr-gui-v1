// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { allFiles } from "./source-files";

// Editorial budget for compact definition captions, not a visual-fit guarantee.
// Accessible names, explanations and data-derived captions have other needs.
const MAX_CAPTION_CHARACTERS = 16;

function literalCaptions(node: ts.Node | undefined): string[] {
  if (node === undefined) return [""];
  if (ts.isJsxText(node)) {
    const text = document.createElement("textarea");
    text.innerHTML = node.text;
    return [text.value];
  }
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isJsxExpression(node)) return literalCaptions(node.expression);
  if (ts.isParenthesizedExpression(node)) return literalCaptions(node.expression);
  if (ts.isConditionalExpression(node)) return [
    ...literalCaptions(node.whenTrue), ...literalCaptions(node.whenFalse)
  ];
  if (ts.isJsxElement(node) || ts.isJsxFragment(node)) return node.children.reduce<string[]>(
    (captions, child) => captions.flatMap(caption => literalCaptions(child).map(part => caption + part)), [""]
  );
  return [];
}

function longCaptions(source: string, file: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const issues: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === "dt") {
      for (const caption of literalCaptions(node).map(text => text.replace(/\s+/g, " ").trim())) {
        if ([...caption].length <= MAX_CAPTION_CHARACTERS) continue;
        const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
        issues.push(`${file}:${line + 1}: "${caption}" exceeds ${MAX_CAPTION_CHARACTERS} characters; shorten the caption and put explanation in its value or help.`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return issues;
}

describe("compact metadata captions", () => {
  it("flags long literal and conditional captions while leaving other text and dynamic data alone", () => {
    expect(longCaptions('<dt>Provider condition</dt>', "future.tsx")).toHaveLength(1);
    expect(longCaptions('<dt>{known ? "Condition" : "Condition accepted"}</dt>', "future.tsx")).toHaveLength(1);
    expect(longCaptions('<dt>Provider <span>condition</span></dt>', "future.tsx")).toHaveLength(1);
    expect(longCaptions('<dt>Failure\n  message</dt>', "future.tsx")).toEqual([]);
    expect(longCaptions('<dt>{backendLabel}</dt><p>A long explanatory sentence belongs here.</p><input aria-label="A deliberately descriptive accessible name" />', "future.tsx")).toEqual([]);
  });

  it("keeps authored definition captions compact throughout application source", () => {
    const root = "/repo/app/src";
    const issues = allFiles(root).filter(file => file.endsWith(".tsx"))
      .flatMap(file => longCaptions(readFileSync(file, "utf8"), relative(root, file)));
    expect(issues).toEqual([]);
  });

  it("counts displayed JSX entities and Unicode characters without decoding JavaScript strings", () => {
    expect(longCaptions('<dt>Temperature &amp; pH</dt>', "future.tsx")).toEqual([]);
    expect(longCaptions('<dt>0123456789abcde&#x1F4C4;</dt>', "future.tsx")).toEqual([]);
    expect(longCaptions('<dt>{"Temperature &amp; pH"}</dt>', "future.tsx")).toHaveLength(1);
  });
});
