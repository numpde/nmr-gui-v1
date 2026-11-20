import { readFileSync, writeFileSync } from "node:fs";

// Captures serve the real app, and signed Upload checks bundle browser fixtures.
// Keep all app dependencies plus their tools; take versions from the app manifest.
const manifest = JSON.parse(readFileSync("package.json", "utf8"));
for (const name of ["playwright", "pngjs", "vite", "@vitejs/plugin-react", "vitest"]) {
  const version = manifest.devDependencies[name];
  if (typeof version !== "string") {
    throw new Error(`Cannot prepare browser dependencies: ${name} is missing from package.json devDependencies.`);
  }
  manifest.dependencies[name] = version;
}
delete manifest.devDependencies;
writeFileSync("package.json", JSON.stringify(manifest));
