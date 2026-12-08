import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  FASTFILE_PATH,
  FASTLANE_VERSION,
  WORKFLOW_PATH,
  changelogPath,
  defaultOptions,
  generateFiles,
  validateOptions,
  type SetupOptions,
} from "../src/lib/generate.js";

type Step = { name?: string; uses?: string; run?: string; if?: string; with?: Record<string, unknown> };
type Workflow = {
  name: string;
  on: { push: { tags: string[] }; workflow_dispatch: null | { inputs: Record<string, unknown> } };
  jobs: Record<string, { if?: string; "runs-on": string; steps: Step[]; env?: Record<string, string> }>;
};

const opts = (o: Partial<SetupOptions> = {}): SetupOptions => ({ ...defaultOptions(), ...o });
const workflowOf = (o: SetupOptions): Workflow => {
  const f = generateFiles(o).find((x) => x.path === WORKFLOW_PATH);
  if (!f) throw new Error("no workflow");
  return parse(f.content) as Workflow;
};
const runs = (w: Workflow, job: string) => w.jobs[job].steps.map((s) => s.run ?? "").join("\n");

function hasRuby(): boolean {
  try {
    execFileSync("ruby", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("generateFiles", () => {
  it("makes the workflow, the Fastfile and the Play release notes by default", () => {
    const files = generateFiles(defaultOptions());
    expect(files.map((f) => f.path)).toEqual([WORKFLOW_PATH, FASTFILE_PATH, changelogPath("en-US")]);
  });

  it("builds both platforms on a tag, and lets a manual run pick them", () => {
    const w = workflowOf(defaultOptions());
    expect(w.name).toBe("Store release");
    expect(w.on.push.tags).toEqual(["v*"]);
    expect(Object.keys(w.on.workflow_dispatch?.inputs ?? {})).toEqual(["android", "ios", "play_track"]);
    expect(Object.keys(w.jobs)).toEqual(["android", "ios"]);
    expect(w.jobs.android.if).toBe("github.event_name != 'workflow_dispatch' || inputs.android");
    expect(w.jobs.ios.if).toBe("github.event_name != 'workflow_dispatch' || inputs.ios");
    expect(w.jobs.android["runs-on"]).toBe("ubuntu-latest");
    expect(w.jobs.ios["runs-on"]).toBe("xcode-27");
  });

  it("uses the pinned fastlane and the Fastfile's lane", () => {
    const w = workflowOf(defaultOptions());
    expect(runs(w, "android")).toContain(`gem install fastlane -v ${FASTLANE_VERSION}`);
    expect(runs(w, "ios")).toContain(`gem install fastlane -v ${FASTLANE_VERSION}`);
    expect(runs(w, "ios")).toContain("fastlane ios release_build");
    const fastfile = generateFiles(defaultOptions()).find((f) => f.path === FASTFILE_PATH)!.content;
    expect(fastfile).toContain("lane :release_build do");
  });

  it("reads the app ID from the Capacitor config, never a hard-coded one", () => {
    const w = workflowOf(defaultOptions());
    for (const job of ["android", "ios"]) {
      expect(runs(w, job)).toContain(`.app.appId || ""`);
      expect(runs(w, job)).toContain('echo "APP_ID=$ID" >> "$GITHUB_ENV"');
    }
  });

  it("only takes keys from GitHub Secrets", () => {
    const text = generateFiles(defaultOptions())[0].content;
    const secrets = [...text.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]).sort();
    expect([...new Set(secrets)]).toEqual([
      "ANDROID_KEYSTORE_BASE64",
      "ANDROID_KEYSTORE_PASSWORD",
      "ANDROID_KEY_ALIAS",
      "ANDROID_KEY_PASSWORD",
      "ASC_ISSUER_ID",
      "ASC_KEY_ID",
      "ASC_KEY_P8",
      "PLAY_SERVICE_ACCOUNT_JSON",
    ]);
  });

  it("leaves out iOS for an Android-only app", () => {
    const o = opts({ ios: false });
    const files = generateFiles(o);
    expect(files.map((f) => f.path)).toEqual([WORKFLOW_PATH, changelogPath("en-US")]);
    const w = workflowOf(o);
    expect(Object.keys(w.jobs)).toEqual(["android"]);
    expect(w.jobs.android.if).toBeUndefined();
    expect(Object.keys(w.on.workflow_dispatch?.inputs ?? {})).toEqual(["play_track"]);
  });

  it("leaves out Android for an iPhone-only app", () => {
    const o = opts({ android: false });
    expect(generateFiles(o).map((f) => f.path)).toEqual([WORKFLOW_PATH, FASTFILE_PATH]);
    const w = workflowOf(o);
    expect(Object.keys(w.jobs)).toEqual(["ios"]);
    expect(w.jobs.ios.if).toBeUndefined();
    expect(w.on.workflow_dispatch).toBeNull();
  });

  it("installs with the repo's package manager", () => {
    expect(runs(workflowOf(opts()), "android")).toContain("npm ci");
    expect(runs(workflowOf(opts({ packageManager: "pnpm" })), "android")).toContain("pnpm install --frozen-lockfile");
    expect(runs(workflowOf(opts({ packageManager: "yarn" })), "android")).toContain("yarn install --frozen-lockfile");
    expect(runs(workflowOf(opts({ packageManager: "yarn-berry" })), "ios")).toContain("yarn install --immutable");
    const node = (o: SetupOptions) => workflowOf(o).jobs.android.steps.find((s) => s.uses === "actions/setup-node@v7")!;
    expect(node(opts()).with).toEqual({ "node-version": 24, cache: "npm" });
    expect(node(opts({ packageManager: "pnpm", nodeVersion: "22" })).with).toEqual({ "node-version": 22 });
  });

  it("syncs committed native folders instead of adding them", () => {
    const fresh = workflowOf(opts());
    expect(runs(fresh, "android")).toContain("npx cap add android");
    expect(runs(fresh, "ios")).toContain("npx cap add ios");
    const kept = workflowOf(opts({ androidCommitted: true, iosCommitted: true }));
    expect(runs(kept, "android")).not.toContain("npx cap add");
    expect(runs(kept, "ios")).not.toContain("npx cap add");
    expect(runs(kept, "android")).toContain("npx cap sync android");
  });

  it("writes the build command as one literal line", () => {
    const cmd = "npm run build:mobile -- --mode=prod # not a YAML comment: really";
    const w = workflowOf(opts({ buildCommand: `  ${cmd}  ` }));
    const step = w.jobs.android.steps.find((s) => s.run?.includes("npx cap sync android"))!;
    expect(step.run!.split("\n")[0]).toBe(cmd);
  });

  it("puts the release notes under the Play language", () => {
    expect(generateFiles(opts({ playLanguage: "ms-MY" })).map((f) => f.path)).toContain(
      "fastlane/metadata/android/ms-MY/changelogs/default.txt",
    );
  });

  it.skipIf(!hasRuby())("writes a Fastfile Ruby accepts", () => {
    const dir = mkdtempSync(join(tmpdir(), "storeduo-"));
    const path = join(dir, "Fastfile");
    writeFileSync(path, generateFiles(defaultOptions()).find((f) => f.path === FASTFILE_PATH)!.content);
    expect(execFileSync("ruby", ["-c", path]).toString()).toContain("Syntax OK");
  });
});

describe("validateOptions", () => {
  it("accepts the defaults", () => {
    expect(validateOptions(defaultOptions())).toEqual([]);
  });

  it.each([
    ["no platform", { android: false, ios: false }],
    ["an empty build command", { buildCommand: "   " }],
    ["a line break", { buildCommand: "npm run build\nrm -rf /" }],
    ["a carriage return", { buildCommand: "npm run build\rx" }],
    ["a GitHub expression", { buildCommand: "echo ${{ secrets.ASC_KEY_P8 }}" }],
    ["a long command", { buildCommand: "x".repeat(201) }],
    ["an unknown package manager", { packageManager: "deno" as never }],
    ["an unknown Node.js", { nodeVersion: "18" as never }],
    ["Node.js 20, which no current Capacitor CLI accepts", { nodeVersion: "20" as never }],
    ["a bad language", { playLanguage: "english" }],
    ["a path in the language", { playLanguage: "../x" }],
    ["a bad trigger", { trigger: "pr" as never }],
    ["a bad subdir", { subdir: "../escape" }],
    ["a bad icon color", { assets: { assetPath: "assets", iconBackground: "red", splashBackground: "#ffffff", splashBackgroundDark: "#000000" } }],
  ])("refuses %s", (_label, change) => {
    const o = opts(change as Partial<SetupOptions>);
    expect(validateOptions(o).length).toBeGreaterThan(0);
    expect(() => generateFiles(o)).toThrow();
  });

  it("supports branch trigger, bun, monorepo subdir, and Easy Mode assets", () => {
    const branchWf = workflowOf(opts({ trigger: "branch", releaseBranch: "main" }));
    expect((branchWf.on.push as unknown as { branches: string[] }).branches).toEqual(["main"]);
    expect(branchWf.jobs.android.env?.TRACK).toContain("'internal'");

    const bunWf = workflowOf(opts({ packageManager: "bun", buildCommand: "bun run build" }));
    expect(bunWf.jobs.android.steps.some((s) => s.uses === "oven-sh/setup-bun@v2")).toBe(true);
    expect(runs(bunWf, "android")).toContain("bun install --frozen-lockfile");

    const monoFiles = generateFiles(opts({ subdir: "apps/web" }));
    expect(monoFiles.map((f) => f.path)).toEqual([
      WORKFLOW_PATH,
      "apps/web/fastlane/Fastfile",
      "apps/web/fastlane/metadata/android/en-US/changelogs/default.txt",
    ]);
    const monoWf = parse(monoFiles[0].content) as Record<string, unknown>;
    const androidJob = (monoWf.jobs as Record<string, Record<string, unknown>>).android;
    expect(androidJob.defaults).toEqual({ run: { "working-directory": "apps/web" } });

    const assetWf = workflowOf(
      opts({
        assets: {
          assetPath: "resources",
          iconBackground: "#ffffff",
          splashBackground: "#112233",
          splashBackgroundDark: "#000000",
        },
      }),
    );
    expect(runs(assetWf, "android")).toContain("--assetPath resources --iconBackgroundColor '#ffffff'");
  });
});
