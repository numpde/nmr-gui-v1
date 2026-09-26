import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function allFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...allFiles(path));
    if (entry.isFile()) files.push(path);
  }
  return files.sort();
}
