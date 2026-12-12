// Inject a real source edit at the copy/validation boundary in launcher tests.
import filesystem from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const originalCopy = filesystem.cp;
filesystem.cp = async (...args) => {
  const result = await originalCopy(...args);
  await filesystem.writeFile(process.env.NMR_GUI_COPY_PROBE_RESULT, JSON.stringify({ snapshot: args[1] }));
  await filesystem.writeFile(process.env.NMR_GUI_COPY_MUTATION_FILE, "changed at copy boundary");
  return result;
};
syncBuiltinESMExports();
