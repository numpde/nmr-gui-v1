/**
 * Project SmilesDrawer 2.4.1's admitted depiction path onto CSP-safe SVG.
 *
 * Exact source matching makes dependency drift a build failure instead of
 * silently publishing unaudited DOM. Remove this patch only when the selected
 * renderer emits no style elements or attributes on the admitted path.
 */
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
    "audit the SVG CSP patch before updating it."
  );
}

// The GUI admits only molecule SVGs with scale=1, no debug overlay, and no
// weights. Positive scale preserves the molecule's natural aspect ratio but
// normally writes inline dimensions. Real browsers report `style-src-attr` as
// soon as SmilesDrawer sets a style attribute, even while the SVG is detached;
// sanitizing the returned SVG cannot undo that violation. Remove those sizing
// writes and rewrite the remaining inline CSS before this dependency executes.
await replaceExactly(
  "src/SvgWrapper.js",
  `        else {
            if (this.svg) {
                this.svg.style.width = scale * width + 'px';
                this.svg.style.height = scale * height + 'px';
            }
        }
`,
  ""
);
await replaceExactly(
  "src/SvgWrapper.js",
  `        // Create styles here as text measurement is done before constructSvg
        this.style = document.createElementNS('http://www.w3.org/2000/svg', 'style');

        // create the css styles
        this.style.appendChild(document.createTextNode(\`
                .element {
                    font: \${this.opts.fontSizeLarge}pt \${this.opts.fontFamily};
                }
                .sub {
                    font: \${this.opts.fontSizeSmall}pt \${this.opts.fontFamily};
                }
            \`));

        if (this.svg) {
            this.svg.appendChild(this.style);
        }
        else {
            this.container = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            this.container.appendChild(this.style);
        }
`,
  `        if (!this.svg) {
            this.container = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        }
`
);
await replaceExactly(
  "src/SvgWrapper.js",
  "        elem.setAttributeNS(null, 'class', 'sub');\n",
  "        elem.setAttributeNS(null, 'class', 'sub');\n" +
    "        elem.setAttributeNS(null, 'font-family', this.opts.fontFamily);\n" +
    "        elem.setAttributeNS(null, 'font-size', this.opts.fontSizeSmall + 'pt');\n"
);
await replaceExactly(
  "src/SvgWrapper.js",
  "        textElem.setAttributeNS(null, 'class', 'element');\n",
  "        textElem.setAttributeNS(null, 'class', 'element');\n" +
    "        textElem.setAttributeNS(null, 'font-family', this.opts.fontFamily);\n" +
    "        textElem.setAttributeNS(null, 'font-size', this.opts.fontSizeLarge + 'pt');\n"
);
await replaceExactly(
  "src/SvgWrapper.js",
  "        g.setAttributeNS(null, 'style', `transform: translateX(${x}px) translateY(${y}px)`);\n",
  "        g.setAttributeNS(null, 'transform', `translate(${x} ${y})`);\n"
);

const publishedStyleConstructor = `this.style=document.createElementNS("http://www.w3.org/2000/svg","style"),this.style.appendChild(document.createTextNode(\`
                .element {
                    font: \${this.opts.fontSizeLarge}pt \${this.opts.fontFamily};
                }
                .sub {
                    font: \${this.opts.fontSizeSmall}pt \${this.opts.fontFamily};
                }
            \`)),this.svg?this.svg.appendChild(this.style):(this.container=document.createElementNS("http://www.w3.org/2000/svg","g"),this.container.appendChild(this.style))`;
const publishedStyleFreeConstructor =
  'this.svg||(this.container=document.createElementNS("http://www.w3.org/2000/svg","g"))';
const publishedSubscriptClass =
  'r.setAttributeNS(null,"class","sub")';
const publishedSubscriptAttributes =
  'r.setAttributeNS(null,"class","sub"),' +
  'r.setAttributeNS(null,"font-family",this.opts.fontFamily),' +
  'r.setAttributeNS(null,"font-size",this.opts.fontSizeSmall+"pt")';
const publishedElementClass =
  'u.setAttributeNS(null,"class","element");';
const publishedElementAttributes =
  'u.setAttributeNS(null,"class","element"),' +
  'u.setAttributeNS(null,"font-family",this.opts.fontFamily),' +
  'u.setAttributeNS(null,"font-size",this.opts.fontSizeLarge+"pt");';
const publishedTranslation =
  'c.setAttributeNS(null,"style",`transform: translateX(${r}px) translateY(${i}px)`)';
const publishedCspSafeTranslation =
  'c.setAttributeNS(null,"transform",`translate(${r} ${i})`)';
const publishedInlineSvgSizing =
  'else this.svg&&(this.svg.style.width=e*i+"px",this.svg.style.height=e*n+"px");';

for (const bundle of [
  "dist/smiles-drawer.min.js",
  "dist/smiles-drawer.min.mjs"
]) {
  await replaceExactly(bundle, publishedInlineSvgSizing, "");
  await replaceExactly(bundle, publishedStyleConstructor, publishedStyleFreeConstructor);
  await replaceExactly(bundle, publishedSubscriptClass, publishedSubscriptAttributes);
  await replaceExactly(bundle, publishedElementClass, publishedElementAttributes);
  await replaceExactly(bundle, publishedTranslation, publishedCspSafeTranslation);
}

/** Replace one audited sequence in place; reject missing or repeated matches. */
async function replaceExactly(relativePath, before, after) {
  const target = path.join(packageRoot, relativePath);
  const source = await readFile(target, "utf8");
  const occurrences = source.split(before).length - 1;
  if (occurrences !== 1) {
    throw new Error(
      `${relativePath} contains ${occurrences} admitted SVG sequences; ` +
      "expected exactly one."
    );
  }
  await writeFile(target, source.replace(before, after));
}
