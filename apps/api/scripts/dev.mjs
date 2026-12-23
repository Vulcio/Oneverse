// `pnpm dev`: compiles src/ as it changes, and restarts the API on what comes out.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const typescript = createRequire(import.meta.url).resolve("typescript/package.json");
const tsc = [join(dirname(typescript), "bin", "tsc"), "-p", "tsconfig.build.json", "--preserveWatchOutput"];
const run = (args, options) => spawn(process.execPath, args, { stdio: "inherit", ...options });

rmSync("dist", { recursive: true, force: true });
// A first build, so there's something to start; type errors are shown and don't stop it.
await new Promise((built) => run(tsc).on("exit", built));

const children = [run([...tsc, "--watch"]), run(["--watch", "--watch-preserve-output", "dist/main.js"])];
const stop = (code) => {
  for (const child of children) child.kill();
  process.exit(code);
};
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
