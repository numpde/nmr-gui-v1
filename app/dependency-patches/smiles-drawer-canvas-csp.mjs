import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const packageRoot = path.resolve("node_modules/smiles-drawer");
const packageMetadata = JSON.parse(await readFile(
  path.join(packageRoot, "package.json"),
  "utf8"
));

if (packageMetadata.version !== "2.4.1") {
  throw new Error(
    `Unsupported smiles-drawer version ${String(packageMetadata.version)}; ` +
    "audit the CSP patch before updating it."
  );
}

// CanvasWrapper writes CSS dimensions only on high-DPI screens. The GUI's
// stylesheet already owns those dimensions, and production deliberately
// rejects runtime style attributes, so remove only those admitted writes.
await replaceExactly(
  "src/CanvasWrapper.js",
  "            this.canvas.style.width = width + 'px';\n" +
    "            this.canvas.style.height = height + 'px';\n",
  ""
);

const publishedCanvasSizeWrites =
  'this.canvas.style.width=e+"px",this.canvas.style.height=t+"px",';
for (const bundle of [
  "dist/smiles-drawer.min.js",
  "dist/smiles-drawer.min.mjs"
]) {
  await replaceExactly(bundle, publishedCanvasSizeWrites, "");
}

async function replaceExactly(relativePath, before, after) {
  const target = path.join(packageRoot, relativePath);
  const source = await readFile(target, "utf8");
  const occurrences = source.split(before).length - 1;
  if (occurrences !== 1) {
    throw new Error(
      `${relativePath} contains ${occurrences} admitted Canvas size-write ` +
      "sequences; expected exactly one."
    );
  }
  await writeFile(target, source.replace(before, after));
}
