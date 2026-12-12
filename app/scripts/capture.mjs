// Run review code and its complete app input tree from one private snapshot.
import { createHash } from "node:crypto";
import { cp, lstat, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [kind, ...args] = process.argv.slice(2);
if (!/^[a-z][a-z0-9-]*$/.test(kind) || args.length !== 1) {
  throw new Error("Run make ui-review/welcome or make ui-review/references.");
}
const source = resolve("app");
// Credentials and local build/dependency state are not capture source inputs.
const isSource = name => !name.startsWith(".") && name !== "node_modules" && name !== "dist";
async function hashes(root, prefix = "") {
  const result = {};
  const entries = (await readdir(join(root, prefix), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (!isSource(entry.name)) continue;
    const relative = join(prefix, entry.name);
    if (entry.isDirectory()) Object.assign(result, await hashes(root, relative));
    else if (entry.isFile()) result[relative] = createHash("sha256").update(await readFile(join(root, relative))).digest("hex");
    else throw new Error(`Capture source must contain only regular files and directories: ${relative}`);
  }
  return result;
}
const scratch = await mkdtemp(join(tmpdir(), "nmr-gui-review-"));
try {
  const snapshot = join(scratch, "app");
  await cp(source, snapshot, { recursive: true, filter: async path => {
    if (path !== source && !isSource(basename(path))) return false;
    const stat = await lstat(path);
    if (!stat.isFile() && !stat.isDirectory()) throw new Error(`Capture source redirects are unsupported: ${path}`);
    return true;
  } });
  const sourceHashes = await hashes(snapshot);
  if (JSON.stringify(sourceHashes) !== JSON.stringify(await hashes(source))) {
    throw new Error("Capture source changed while copying. Rerun the same review command.");
  }
  const contract = JSON.parse(await readFile(join(snapshot, "scripts/review-captures.json"), "utf8"));
  const definition = Object.hasOwn(contract, kind) && contract[kind];
  if (!definition || !["script", "defaultName", "manifest"].every(key => typeof definition[key] === "string" && definition[key])) throw new Error(`Invalid review definition: ${kind}`);
  if (!/^[a-zA-Z0-9_-]+\.mjs$/.test(definition.script)) throw new Error(`Invalid review script: ${kind}`);
  const name = args[0] || definition.defaultName;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw new Error("Provide a safe capture name.");
  const { captureManifestPath } = await import(pathToFileURL(join(snapshot, "scripts/capture-manifest.mjs")).href);
  const manifest = captureManifestPath(definition.manifest.replaceAll("{name}", name));
  // Dependencies remain the verified image input and never enter the snapshot.
  await symlink("/work/node_modules", join(snapshot, "node_modules"), "dir");
  process.env.UI_REVIEW_SOURCE_MANIFEST = join(scratch, "source.json");
  process.env.UI_REVIEW_MANIFEST_PATH = manifest;
  await writeFile(process.env.UI_REVIEW_SOURCE_MANIFEST, JSON.stringify(sourceHashes));
  process.argv = [process.execPath, join(snapshot, "scripts", definition.script), name];
  process.chdir(scratch);
  await import(pathToFileURL(process.argv[1]).href);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
