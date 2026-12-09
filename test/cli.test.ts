import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { main } from "../src/cli/index.js";
import { requiredSecrets, WORKFLOW_PATH } from "../src/lib/generate.js";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const FIXTURES = join(REPO_ROOT, "tests", "fixtures", "apps");

function runCli(argv: string[]): { code: number; stdout: string; stderr: string } {
  let stdout = "";
  let stderr = "";
  const logSpy = vi.spyOn(console, "log").mockImplementation((...a) => {
    stdout += `${a.join(" ")}\n`;
  });
  const errSpy = vi.spyOn(console, "error").mockImplementation((...a) => {
    stderr += `${a.join(" ")}\n`;
  });
  const warnSpy = vi.spyOn(console, "warn").mockImplementation((...a) => {
    stderr += `${a.join(" ")}\n`;
  });
  try {
    const code = main(argv);
    return { code, stdout, stderr };
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
    warnSpy.mockRestore();
  }
}

function copyFixture(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), `storeduo-${name}-`));
  cpSync(join(FIXTURES, name), dir, { recursive: true });
  mkdirSync(join(dir, ".git"), { recursive: true }); // simulate git root
  return dir;
}

function makeValidPng1024(): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, 1024, false);
  view.setUint32(20, 1024, false);
  bytes[24] = 8;
  bytes[25] = 2; // RGB, no alpha
  return bytes;
}

describe("CLI end-to-end", () => {
  it("checks and initializes a vite-react fixture with --trigger branch", () => {
    const dir = copyFixture("vite-react");
    const chk = runCli(["check", "--dir", dir, "--json"]);
    expect(chk.code).toBe(0);
    const parsed = JSON.parse(chk.stdout);
    expect(parsed.kind).toBe("web-build");
    expect(parsed.framework).toBe("vite");
    expect(parsed.detectedWebDir).toBe("dist");

    const init = runCli([
      "init",
      "--dir",
      dir,
      "--app-id",
      "com.acme.viteapp",
      "--app-name",
      "Vite App",
      "--trigger",
      "branch",
      "--branch",
      "main",
      "--json",
    ]);
    expect(init.code).toBe(0);
    const res = JSON.parse(init.stdout);
    expect(res.ok).toBe(true);
    expect(existsSync(join(dir, "capacitor.config.json"))).toBe(true);
    expect(existsSync(join(dir, WORKFLOW_PATH))).toBe(true);
    expect(existsSync(join(dir, "fastlane/Fastfile"))).toBe(true);

    const wf = readFileSync(join(dir, WORKFLOW_PATH), "utf8");
    expect(wf).toContain('branches: ["main"]');
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    expect(pkg.dependencies["@capacitor/core"]).toBeDefined();
    expect(pkg.devDependencies["@capacitor/cli"]).toBeDefined();
  });

  it("initializes plain-html fixture with copy script, .gitignore, and resources/ icon fallback", () => {
    const dir = copyFixture("plain-html");
    const iconPath = join(dir, "my-icon.png");
    writeFileSync(iconPath, makeValidPng1024());

    const init = runCli([
      "init",
      "--dir",
      dir,
      "--app-id",
      "com.acme.plainhtml",
      "--app-name",
      "Plain Site",
      "--icon",
      iconPath,
      "--json",
    ]);
    expect(init.code).toBe(0);
    expect(existsSync(join(dir, "package.json"))).toBe(true);
    expect(existsSync(join(dir, "scripts/storeduo-copy-web.mjs"))).toBe(true);
    expect(existsSync(join(dir, "resources/logo.png"))).toBe(true);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toContain("www/");
  });

  it("refuses next-server fixture with blockers", () => {
    const dir = copyFixture("next-server");
    const chk = runCli(["check", "--dir", dir, "--json"]);
    expect(chk.code).toBe(1);
    expect(JSON.parse(chk.stdout).kind).toBe("needs-server");

    const init = runCli(["init", "--dir", dir, "--app-id", "com.acme.srv", "--app-name", "Srv", "--json"]);
    expect(init.code).toBe(1);
  });

  it("supports monorepo --dir apps/web placing workflow at git root", () => {
    const root = copyFixture("monorepo-web");
    const appDir = join(root, "apps", "web");
    const init = runCli([
      "init",
      "--dir",
      appDir,
      "--app-id",
      "com.acme.mono",
      "--app-name",
      "Mono App",
      "--json",
    ]);
    expect(init.code).toBe(0);
    expect(existsSync(join(root, WORKFLOW_PATH))).toBe(true);
    expect(existsSync(join(appDir, "capacitor.config.json"))).toBe(true);
    expect(existsSync(join(appDir, "fastlane/Fastfile"))).toBe(true);
    expect(readFileSync(join(root, WORKFLOW_PATH), "utf8")).toContain("working-directory: apps/web");
  });

  it("verifies icons and lists required secrets", () => {
    const dir = mkdtempSync(join(tmpdir(), "storeduo-icon-"));
    const icon = join(dir, "icon.png");
    writeFileSync(icon, makeValidPng1024());
    const v = runCli(["verify-icon", icon, "--ios", "--json"]);
    expect(v.code).toBe(0);
    expect(JSON.parse(v.stdout).ok).toBe(true);

    const sec = runCli(["secrets", "--platforms", "android,ios", "--json"]);
    expect(sec.code).toBe(0);
    expect(JSON.parse(sec.stdout).secrets.length).toBe(8);
  });

  it("auto-fills PWA manifest name/colors and generates cadence + PR CI workflows", () => {
    const dir = copyFixture("vite-react");
    mkdirSync(join(dir, "public"), { recursive: true });
    writeFileSync(
      join(dir, "public", "manifest.webmanifest"),
      JSON.stringify({
        short_name: "PocketBudget",
        background_color: "#0f172a",
        theme_color: "#10b981",
      }),
    );
    writeFileSync(join(dir, "public", "sw.js"), "self.addEventListener('fetch', () => {});\n");
    const iconPath = join(dir, "pwa-icon.png");
    writeFileSync(iconPath, makeValidPng1024());

    const chk = runCli(["check", "--dir", dir, "--json"]);
    expect(chk.code).toBe(0);
    const chkJson = JSON.parse(chk.stdout);
    expect(chkJson.pwa?.suggestedAppName).toBe("PocketBudget");
    expect(chkJson.pwa?.backgroundColor).toBe("#0f172a");

    const init = runCli([
      "init",
      "--dir",
      dir,
      "--app-id",
      "com.acme.pocketbudget",
      "--trigger",
      "cadence",
      "--ci",
      "--icon",
      iconPath,
      "--json",
    ]);
    expect(init.code).toBe(0);
    const capCfg = JSON.parse(readFileSync(join(dir, "capacitor.config.json"), "utf8"));
    expect(capCfg.appName).toBe("PocketBudget");

    const wf = readFileSync(join(dir, WORKFLOW_PATH), "utf8");
    expect(wf).toContain('cron: "17 3 * * 2"');
    expect(wf).toContain("--iconBackgroundColor '#0f172a'");
    expect(wf).toContain("--splashBackgroundColor '#0f172a'");
    expect(existsSync(join(dir, ".github/workflows/storeduo-ci.yml"))).toBe(true);
  });
});

describe("Agent Skill integrity", () => {
  it("bundles SKILL.md and all referenced files", () => {
    const sp = runCli(["skill-path"]);
    expect(sp.code).toBe(0);
    const skillDir = sp.stdout.trim();
    const skillMd = readFileSync(join(skillDir, "SKILL.md"), "utf8");
    expect(skillMd).toContain("name: storeduo");

    for (const ref of ["references/store-setup.md", "references/secrets.md", "references/frameworks.md"]) {
      expect(skillMd).toContain(ref);
      expect(existsSync(join(skillDir, ref))).toBe(true);
    }

    const secretsDoc = readFileSync(join(skillDir, "references", "secrets.md"), "utf8");
    for (const secret of requiredSecrets({ android: true, ios: true })) {
      expect(secretsDoc).toContain(secret.name);
    }

    const target = mkdtempSync(join(tmpdir(), "storeduo-skill-install-"));
    const inst = runCli(["install-skill", "--dir", target, "--agent", "all", "--json"]);
    expect(inst.code).toBe(0);
    expect(existsSync(join(target, ".claude/skills/storeduo/SKILL.md"))).toBe(true);
    expect(existsSync(join(target, ".cursor/skills/storeduo/SKILL.md"))).toBe(true);
    expect(existsSync(join(target, ".agents/skills/storeduo/SKILL.md"))).toBe(true);
  });
});
