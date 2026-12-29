import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

// Runs the app from source with the Electron in node_modules.
const executable = createRequire(import.meta.url)("electron");
const result = spawnSync(executable, [import.meta.dirname, ...process.argv.slice(2)], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
