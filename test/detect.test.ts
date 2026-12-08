import { describe, expect, it } from "vitest";
import {
  detect,
  detectPackageManager,
  hasBlockers,
  nextUsesStaticExport,
  nodeVersionsFor,
  readCapacitorConfig,
  type RepoSnapshot,
} from "../src/lib/detect.js";

const pkg = (p: Record<string, unknown>) => JSON.stringify({ name: "app", version: "1.0.0", ...p });
const capDeps = { dependencies: { "@capacitor/core": "^8.0.0" }, devDependencies: { "@capacitor/cli": "^8.0.0", "@capacitor/assets": "^4.0.0" } };
const capJson = (c: Record<string, unknown>) => ({ name: "capacitor.config.json", text: JSON.stringify(c) });

function good(extra: Partial<RepoSnapshot> = {}): RepoSnapshot {
  return {
    root: ["package.json", "package-lock.json", "capacitor.config.json", "assets/", "src/"],
    packageJson: pkg({ scripts: { build: "vite build" }, ...capDeps, devDependencies: { ...capDeps.devDependencies, vite: "^7" } }),
    capacitorConfig: capJson({ appId: "com.friend.app", appName: "Friend", webDir: "dist" }),
    assetFiles: ["icon-only.png", "splash.png"],
    ...extra,
  };
}

const titles = (s: RepoSnapshot, level: string) => detect(s).findings.filter((f) => f.level === level).map((f) => f.title);

describe("readCapacitorConfig", () => {
  it("reads JSON", () => {
    expect(readCapacitorConfig(capJson({ appId: "a.b", appName: "A", webDir: "www" }))).toEqual({
      appId: "a.b",
      appName: "A",
      webDir: "www",
    });
  });

  it("reads a TypeScript config's string literals", () => {
    const text = `import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'com.friend.app',
  appName: "Friend",
  webDir: \`out\`,
};
export default config;`;
    expect(readCapacitorConfig({ name: "capacitor.config.ts", text })).toEqual({
      appId: "com.friend.app",
      appName: "Friend",
      webDir: "out",
    });
  });

  it("survives broken JSON", () => {
    expect(readCapacitorConfig({ name: "capacitor.config.json", text: "{" })).toEqual({});
  });
});

describe("detect", () => {
  it("finds nothing to fix in a ready Vite app", () => {
    const d = detect(good());
    expect(hasBlockers(d)).toBe(false);
    expect(titles(good(), "warning")).toEqual([]);
    expect(d.appId).toBe("com.friend.app");
    expect(d.framework).toBe("vite");
    expect(d.version).toBe("1.0.0");
    expect(d.suggested).toMatchObject({ packageManager: "npm", buildCommand: "npm run build", androidCommitted: false });
  });

  it("classifies a plain web app without Capacitor as ready to wrap", () => {
    const s = good({ capacitorConfig: undefined, packageJson: pkg({ scripts: { build: "vite build" }, devDependencies: { vite: "^7" } }) });
    const d = detect(s);
    expect(d.kind).toBe("web-build");
    expect(hasBlockers(d)).toBe(false);
    expect(d.detectedWebDir).toBe("dist");
  });

  it("stops when neither package.json nor static HTML is found", () => {
    expect(titles(good({ packageJson: undefined, capacitorConfig: undefined, root: ["README.md"] }), "blocker")).toContain(
      "No package.json or static web entry found",
    );
  });

  it("stops on a missing or invalid app ID", () => {
    expect(titles(good({ capacitorConfig: capJson({ webDir: "dist" }) }), "blocker")).toContain(
      "No appId in the Capacitor config",
    );
    expect(titles(good({ capacitorConfig: capJson({ appId: "myapp" }) }), "blocker")).toContain(
      '"myapp" isn\'t a valid app ID',
    );
  });

  it("warns about a placeholder app ID", () => {
    expect(titles(good({ capacitorConfig: capJson({ appId: "io.ionic.starter", webDir: "dist" }) }), "warning")).toContain(
      "App ID io.ionic.starter is a placeholder",
    );
  });

  it("stops on a version the stores refuse", () => {
    const s = good({ packageJson: pkg({ ...capDeps, version: "1.0.0-beta", scripts: { build: "x" } }) });
    expect(titles(s, "blocker")).toContain('Version "1.0.0-beta" won\'t work in the stores');
  });

  it("needs static export for Next.js", () => {
    const nextPkg = pkg({ ...capDeps, dependencies: { ...capDeps.dependencies, next: "^16" }, scripts: { build: "next build" } });
    const base = good({ packageJson: nextPkg, capacitorConfig: capJson({ appId: "com.friend.app", webDir: "out" }) });

    const none = { ...base, root: [...base.root, "next.config.ts"], nextConfig: { name: "next.config.ts", text: "export default {}" } };
    expect(titles(none, "blocker")).toContain("Next.js isn't set to static export");

    const on = { ...none, nextConfig: { name: "next.config.ts", text: "const c = { output: 'export' }; export default c" } };
    expect(hasBlockers(detect(on))).toBe(false);
    expect(detect(on).nextStaticExport).toBe(true);
    expect(titles(on, "ok")).toContain("Next.js static export is on");

    const wrongDir = { ...on, capacitorConfig: capJson({ appId: "com.friend.app", webDir: "dist" }) };
    expect(titles(wrongDir, "warning")).toContain('webDir is "dist", but Next.js exports to "out"');
  });

  it("picks the package manager from the lock file", () => {
    expect(detectPackageManager(["pnpm-lock.yaml"])).toBe("pnpm");
    expect(detectPackageManager(["yarn.lock"])).toBe("yarn");
    expect(detectPackageManager(["yarn.lock", ".yarnrc.yml"])).toBe("yarn-berry");
    expect(detectPackageManager(["package-lock.json"])).toBe("npm");
    expect(detect(good({ root: ["package.json", "pnpm-lock.yaml"] })).suggested.buildCommand).toBe("pnpm run build");
  });

  it("refuses Yarn Plug'n'Play", () => {
    expect(titles(good({ root: ["package.json", "yarn.lock", ".yarnrc.yml", ".pnp.cjs"] }), "blocker")).toContain(
      "Yarn Plug'n'Play isn't supported",
    );
  });

  it("notices committed native folders", () => {
    const d = detect(good({ root: ["package.json", "android/", "ios/"] }));
    expect(d.suggested.androidCommitted).toBe(true);
    expect(d.suggested.iosCommitted).toBe(true);
  });

  it("warns about a missing icon and an existing Fastfile", () => {
    const s = good({ assetFiles: undefined, fastlaneFiles: ["Fastfile", "Appfile"] });
    expect(titles(s, "warning")).toEqual(["No app icon found", "You already have a fastlane/Fastfile"]);
  });

  it("matches output: 'export' in any quote style", () => {
    expect(nextUsesStaticExport(`output: "export"`)).toBe(true);
    expect(nextUsesStaticExport("output:`export`")).toBe(true);
    expect(nextUsesStaticExport(`output: "standalone"`)).toBe(false);
  });
});

describe("detect, version text", () => {
  it("shows Capacitor's version without the range sign", () => {
    expect(titles(good(), "ok")).toContain("Capacitor 8.0.0 found");
  });
});

describe("Node.js for the Capacitor CLI", () => {
  it("needs 24 for Capacitor 9 and for unreadable ranges", () => {
    expect(nodeVersionsFor("^9.1.1")).toEqual(["24"]);
    expect(nodeVersionsFor("latest")).toEqual(["24"]);
    expect(nodeVersionsFor(undefined)).toEqual(["24"]);
  });

  it("allows 22 for Capacitor 8 and older", () => {
    expect(nodeVersionsFor("~8.3.0")).toEqual(["22", "24"]);
    expect(nodeVersionsFor("7.6.11")).toEqual(["22", "24"]);
  });

  it("suggests the newest allowed version", () => {
    expect(detect(good()).nodeVersions).toEqual(["22", "24"]);
    expect(detect(good()).suggested.nodeVersion).toBe("24");
    const nine = good({ packageJson: pkg({ scripts: { build: "x" }, dependencies: { "@capacitor/core": "^9.1.1" }, devDependencies: { "@capacitor/cli": "^9.1.1", "@capacitor/assets": "^4.0.0" } }) });
    expect(detect(nine).nodeVersions).toEqual(["24"]);
  });
});
