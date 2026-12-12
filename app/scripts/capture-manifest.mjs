import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export function captureManifestPath(path) {
  if (typeof path !== "string" || !path.endsWith(".json") ||
      !path.split("/").every(part => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part))) {
    throw new Error("Capture manifest must remain inside its output directory.");
  }
  return path;
}

export async function writeCaptureManifest(document, outputDirectory = "/output") {
  const destination = resolve(outputDirectory, captureManifestPath(process.env.UI_REVIEW_MANIFEST_PATH));
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(document, null, 2) + "\n");
}
