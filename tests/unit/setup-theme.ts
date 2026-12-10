import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";

// Browser documents run the same classic controller before importing components.
if (typeof window !== "undefined") {
  runInThisContext(readFileSync("src/theme.js", "utf8"));
}
