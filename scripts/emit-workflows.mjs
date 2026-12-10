// Emits a matrix of generated GitHub Actions workflows for actionlint validation.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CI_WORKFLOW_PATH, defaultOptions, generateFiles, WORKFLOW_PATH } from "../dist/lib/generate.js";

const outDir = process.argv[2] ?? ".tmp-workflows";
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const base = defaultOptions();

const matrix = [
  ["default-tag-both-npm", base],
  ["android-only", { ...base, ios: false }],
  ["ios-only", { ...base, android: false }],
  ["branch-trigger-main", { ...base, trigger: "branch", releaseBranch: "main" }],
  ["branch-trigger-release", { ...base, trigger: "branch", releaseBranch: "release/mobile" }],
  ["cadence-both", { ...base, trigger: "cadence", releaseBranch: "main" }],
  ["cadence-android-only", { ...base, trigger: "cadence", ios: false }],
  ["cadence-ios-only", { ...base, trigger: "cadence", android: false }],
  ["cadence-monorepo", { ...base, trigger: "cadence", subdir: "apps/web" }],
  ["pnpm-node22", { ...base, packageManager: "pnpm", nodeVersion: "22" }],
  ["yarn-committed", { ...base, packageManager: "yarn", androidCommitted: true, iosCommitted: true }],
  ["yarn-berry", { ...base, packageManager: "yarn-berry" }],
  ["bun", { ...base, packageManager: "bun", buildCommand: "bun run build" }],
  ["none-custom-build", { ...base, packageManager: "none", buildCommand: "hugo" }],
  ["monorepo-subdir", { ...base, subdir: "apps/web" }],
  ["with-ci-both", { ...base, ci: true }],
  ["with-ci-ios-only", { ...base, android: false, ci: true }],
  ["with-ci-monorepo", { ...base, subdir: "apps/web", ci: true }],
  [
    "easy-mode-assets",
    {
      ...base,
      assets: {
        assetPath: "resources",
        iconBackground: "#ffffff",
        splashBackground: "#112233",
        splashBackgroundDark: "#000000",
      },
    },
  ],
  ["flutter-tag-both", { ...base, runtime: "flutter" }],
  ["flutter-cadence-both", { ...base, runtime: "flutter", trigger: "cadence", releaseBranch: "main" }],
  ["flutter-branch-main", { ...base, runtime: "flutter", trigger: "branch", releaseBranch: "main" }],
  ["flutter-android-only", { ...base, runtime: "flutter", ios: false }],
  ["flutter-ios-only", { ...base, runtime: "flutter", android: false }],
  ["flutter-pinned-ci", { ...base, runtime: "flutter", flutterVersion: "3.29.0", ci: true }],
  ["flutter-monorepo-ci", { ...base, runtime: "flutter", subdir: "apps/mobile", ci: true }],
];

let emitted = 0;
for (const [name, opts] of matrix) {
  const files = generateFiles(opts);
  const wf = files.find((f) => f.path === WORKFLOW_PATH);
  if (!wf) throw new Error(`Missing workflow for ${name}`);
  writeFileSync(join(outDir, `${name}.yml`), wf.content, "utf8");
  emitted++;
  const ci = files.find((f) => f.path === CI_WORKFLOW_PATH);
  if (ci) {
    writeFileSync(join(outDir, `${name}-ci.yml`), ci.content, "utf8");
    emitted++;
  }
}

console.log(`Emitted ${emitted} workflow files across ${matrix.length} variants to ${outDir}`);
