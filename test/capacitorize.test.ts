import { describe, expect, it } from "vitest";
import {
  addCapacitorPackages,
  addStaticExport,
  appendGitignore,
  CAPACITOR_ASSETS_VERSION,
  CAPACITOR_VERSION,
  chooseAssetDir,
  createStaticPackageJson,
  generateCapacitorConfig,
  validateCapacitorChoices,
} from "../src/lib/capacitorize.js";

describe("validateCapacitorChoices", () => {
  it("accepts valid choices and rejects placeholders/bad paths", () => {
    expect(validateCapacitorChoices({ appId: "com.acme.demo", appName: "Demo", webDir: "dist" })).toEqual([]);
    expect(validateCapacitorChoices({ appId: "com.example.demo", appName: "Demo", webDir: "dist" }).length).toBe(1);
    expect(validateCapacitorChoices({ appId: "com.acme.demo", appName: "x".repeat(31), webDir: "." }).length).toBe(2);
  });
});

describe("generateCapacitorConfig", () => {
  it("writes 2-space JSON with trailing newline", () => {
    const f = generateCapacitorConfig({ appId: "com.acme.demo", appName: "Demo", webDir: "dist" });
    expect(f.path).toBe("capacitor.config.json");
    expect(f.content).toBe('{\n  "appId": "com.acme.demo",\n  "appName": "Demo",\n  "webDir": "dist"\n}\n');
  });
});

describe("addCapacitorPackages", () => {
  it("adds missing Capacitor packages without touching existing versions or indent", () => {
    const input = '{\n    "name": "demo",\n    "dependencies": {\n        "react": "^19.0.0",\n        "@capacitor/core": "^8.0.0"\n    }\n}\n';
    const out = addCapacitorPackages(input, { android: true, ios: false });
    expect(out.includes('    "version": "1.0.0"')).toBe(true);
    const parsed = JSON.parse(out);
    expect(parsed.dependencies["@capacitor/core"]).toBe("^8.0.0");
    expect(parsed.dependencies["@capacitor/android"]).toBe(`^${CAPACITOR_VERSION}`);
    expect(parsed.dependencies["@capacitor/ios"]).toBeUndefined();
    expect(parsed.devDependencies["@capacitor/cli"]).toBe(`^${CAPACITOR_VERSION}`);
    expect(parsed.devDependencies["@capacitor/assets"]).toBe(`^${CAPACITOR_ASSETS_VERSION}`);
  });
});

describe("createStaticPackageJson", () => {
  it("creates a valid npm-safe package.json", () => {
    const out = createStaticPackageJson("My Site!!", "node scripts/storeduo-copy-web.mjs", {
      android: true,
      ios: true,
    });
    const parsed = JSON.parse(out);
    expect(parsed.name).toBe("my-site");
    expect(parsed.version).toBe("1.0.0");
    expect(parsed.private).toBe(true);
    expect(parsed.dependencies["@capacitor/ios"]).toBe(`^${CAPACITOR_VERSION}`);
  });
});

describe("addStaticExport", () => {
  it("adds output: export and images.unoptimized to simple configs", () => {
    const res = addStaticExport("next.config.ts", `const nextConfig: NextConfig = {\n  reactStrictMode: true,\n};\nexport default nextConfig;\n`);
    expect(res.edited).toBe(true);
    expect(res.content).toContain('output: "export",');
    expect(res.content).toContain("images: { unoptimized: true },");
  });

  it("leaves wrapped or complex configs untouched with a reason", () => {
    const res = addStaticExport("next.config.mjs", `export default withPWA({ reactStrictMode: true });`);
    expect(res.edited).toBe(false);
    expect(res.reason).toContain("wrapper/function");
  });
});

describe("chooseAssetDir & appendGitignore", () => {
  it("falls back to resources/ when assets/ has non-icon site files", () => {
    expect(chooseAssetDir(["src/"], undefined)).toBe("assets");
    expect(chooseAssetDir(["assets/"], ["style.css", "hero.jpg"])).toBe("resources");
    expect(chooseAssetDir(["assets/"], ["logo.png"])).toBe("assets");
  });

  it("appends www/ to .gitignore without duplicating", () => {
    const once = appendGitignore("node_modules/\n", "www/");
    expect(once).toBe("node_modules/\nwww/\n");
    expect(appendGitignore(once, "www/")).toBe(once);
  });
});
