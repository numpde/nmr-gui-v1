import { writeFileSync } from "node:fs";

const outputPath = process.argv[2];
const origin = process.env.NMR_API_ORIGIN;

if (outputPath === undefined) {
  throw new Error("write-runtime-config requires an output path.");
}

let url;
try {
  url = new URL(origin);
} catch {
  throw new Error("NMR_API_ORIGIN must be an HTTP(S) origin.");
}

if (
  !["http:", "https:"].includes(url.protocol) ||
  url.username !== "" ||
  url.password !== "" ||
  url.pathname !== "/" ||
  url.search !== "" ||
  url.hash !== ""
) {
  throw new Error("NMR_API_ORIGIN must be an HTTP(S) origin.");
}

const runtimeConfig = {
  nmrApiOrigin: url.origin
};

writeFileSync(
  outputPath,
  `window.__NMR_GUI_RUNTIME_CONFIG__ = ${JSON.stringify(runtimeConfig)};\n`
);
