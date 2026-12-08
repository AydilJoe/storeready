// Executes `run:` steps from a generated storeduo.yml workflow in smoke CI.
// Usage: node scripts/run-generated-steps.mjs <workflow.yml> --job android [--until "Check the bundle is signed"]

import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parse } from "yaml";

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  options: {
    job: { type: "string", default: "android" },
    until: { type: "string" },
    cwd: { type: "string", default: "." },
  },
  allowPositionals: true,
});

const workflowPath = positionals[0];
if (!workflowPath) {
  console.error("Usage: node scripts/run-generated-steps.mjs <workflow.yml> --job android [--until <step>] [--cwd <dir>]");
  process.exit(2);
}

const doc = parse(readFileSync(workflowPath, "utf8"));
const job = doc?.jobs?.[values.job];
if (!job) {
  console.error(`Job "${values.job}" not found in ${workflowPath}`);
  process.exit(1);
}

const defaultWorkDir = job.defaults?.run?.["working-directory"];

for (const step of job.steps ?? []) {
  if (!step.run) continue;
  const stepName = step.name ?? step.run.split("\n")[0];
  const stepWorkDir = step["working-directory"] ?? defaultWorkDir;
  const cwd = stepWorkDir ? join(values.cwd, stepWorkDir) : values.cwd;
  console.log(`\n=== Running step: ${stepName} (cwd: ${cwd}) ===`);
  execSync(step.run, {
    cwd,
    stdio: "inherit",
    shell: "/bin/bash",
    env: process.env,
  });
  if (values.until && stepName === values.until) {
    console.log(`\nReached --until step: ${values.until}`);
    break;
  }
}
