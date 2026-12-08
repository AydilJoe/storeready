// Pure Capacitor scaffolding & file-editing helpers (no I/O).
// Used by the CLI to wrap any existing web project with Capacitor.

import type { GeneratedFile } from "./generate.js";

export const CAPACITOR_VERSION = "9.1.1";
export const CAPACITOR_ASSETS_VERSION = "4.0.0";

export const APP_ID_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface CapacitorChoices {
  appId: string;
  appName: string;
  webDir: string;
  iconBackground?: string;
  splashBackground?: string;
  splashBackgroundDark?: string;
}

export function validateCapacitorChoices(c: CapacitorChoices): string[] {
  const errors: string[] = [];
  if (!c.appId || !APP_ID_RE.test(c.appId)) {
    errors.push(
      `Invalid appId "${c.appId ?? ""}". Use reverse-domain format like com.yourname.yourapp.`,
    );
  } else if (c.appId.startsWith("com.example") || c.appId.startsWith("io.ionic.starter")) {
    errors.push(`Placeholder appId "${c.appId}" is refused by the app stores. Choose your own.`);
  }

  const name = (c.appName ?? "").trim();
  if (!name || name.length > 30 || /[\u0000-\u001f\u007f]/.test(name)) {
    errors.push("appName must be 1 to 30 printable characters (App Store limit).");
  }

  const dir = (c.webDir ?? "").trim();
  if (
    !dir ||
    dir === "." ||
    dir.startsWith("/") ||
    dir.includes("\\") ||
    dir.split("/").some((seg) => seg === "" || seg === "." || seg === "..")
  ) {
    errors.push(`Invalid webDir "${c.webDir ?? ""}". Must be a relative subfolder like dist or out.`);
  }

  for (const [label, value] of [
    ["iconBackground", c.iconBackground],
    ["splashBackground", c.splashBackground],
    ["splashBackgroundDark", c.splashBackgroundDark],
  ] as const) {
    if (value !== undefined && !HEX_COLOR_RE.test(value)) {
      errors.push(`${label} must be a 6-digit hex colour like #ffffff.`);
    }
  }
  return errors;
}

export function generateCapacitorConfig(c: CapacitorChoices): GeneratedFile {
  const config = {
    appId: c.appId,
    appName: c.appName.trim(),
    webDir: c.webDir.trim(),
  };
  return {
    path: "capacitor.config.json",
    content: `${JSON.stringify(config, null, 2)}\n`,
  };
}

function detectIndent(jsonText: string): string {
  const m = jsonText.match(/\n([ \t]+)"/);
  return m ? m[1] : "  ";
}

function sortKeys(obj: Record<string, string>): Record<string, string> {
  const sorted: Record<string, string> = {};
  for (const k of Object.keys(obj).sort()) {
    sorted[k] = obj[k];
  }
  return sorted;
}

/**
 * Adds Capacitor packages to an existing package.json string without overwriting
 * existing versions or scrambling unrelated key order/indentation.
 */
export function addCapacitorPackages(
  pkgText: string,
  platforms: { android: boolean; ios: boolean },
): string {
  const indent = detectIndent(pkgText);
  const trailingNewline = pkgText.endsWith("\n") ? "\n" : "";
  const parsed = JSON.parse(pkgText) as Record<string, unknown>;

  if (typeof parsed.version !== "string" || !parsed.version.trim()) {
    parsed.version = "1.0.0";
  }

  const deps: Record<string, string> =
    parsed.dependencies && typeof parsed.dependencies === "object"
      ? { ...(parsed.dependencies as Record<string, string>) }
      : {};
  const devDeps: Record<string, string> =
    parsed.devDependencies && typeof parsed.devDependencies === "object"
      ? { ...(parsed.devDependencies as Record<string, string>) }
      : {};

  const wantedDeps: [string, string][] = [["@capacitor/core", `^${CAPACITOR_VERSION}`]];
  if (platforms.android) wantedDeps.push(["@capacitor/android", `^${CAPACITOR_VERSION}`]);
  if (platforms.ios) wantedDeps.push(["@capacitor/ios", `^${CAPACITOR_VERSION}`]);

  const wantedDevDeps: [string, string][] = [
    ["@capacitor/cli", `^${CAPACITOR_VERSION}`],
    ["@capacitor/assets", `^${CAPACITOR_ASSETS_VERSION}`],
  ];

  let touchedDeps = false;
  for (const [name, ver] of wantedDeps) {
    if (!deps[name] && !devDeps[name]) {
      deps[name] = ver;
      touchedDeps = true;
    }
  }

  let touchedDevDeps = false;
  for (const [name, ver] of wantedDevDeps) {
    if (!devDeps[name] && !deps[name]) {
      devDeps[name] = ver;
      touchedDevDeps = true;
    }
  }

  if (touchedDeps) parsed.dependencies = sortKeys(deps);
  if (touchedDevDeps) parsed.devDependencies = sortKeys(devDeps);

  return `${JSON.stringify(parsed, null, indent)}${trailingNewline}`;
}

export function npmSafeName(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "");
  return clean || "my-app";
}

export function createStaticPackageJson(
  repoName: string,
  buildCommand: string,
  platforms: { android: boolean; ios: boolean },
): string {
  const base = JSON.stringify(
    {
      name: npmSafeName(repoName),
      version: "1.0.0",
      private: true,
      scripts: {
        build: buildCommand,
      },
    },
    null,
    2,
  );
  return `${addCapacitorPackages(`${base}\n`, platforms)}`;
}

export const COPY_WEB_SCRIPT_PATH = "scripts/storeduo-copy-web.mjs";

export const COPY_WEB_SCRIPT = `// Generated by storeduo. Copies root static web files into www/ for Capacitor.
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const SKIP = new Set([
  ".git",
  ".github",
  "node_modules",
  "www",
  "android",
  "ios",
  "fastlane",
  "scripts",
  "assets",
  "resources",
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "capacitor.config.json",
  "capacitor.config.ts",
  "capacitor.config.js",
]);

rmSync("www", { recursive: true, force: true });
mkdirSync("www", { recursive: true });

for (const entry of readdirSync(".", { withFileTypes: true })) {
  if (entry.name.startsWith(".") || SKIP.has(entry.name)) continue;
  cpSync(entry.name, join("www", entry.name), { recursive: true });
}
`;

export function appendGitignore(existing: string | undefined, entry: string): string {
  const lines = (existing ?? "").split(/\r?\n/);
  if (lines.some((l) => l.trim() === entry)) {
    return existing ?? `${entry}\n`;
  }
  const base = existing ? (existing.endsWith("\n") ? existing : `${existing}\n`) : "";
  return `${base}${entry}\n`;
}

export interface StaticExportEditResult {
  edited: boolean;
  content?: string;
  reason?: string;
}

/**
 * Edits simple next.config.{ts,mjs,js,cjs} files to enable `output: "export"`
 * and `images: { unoptimized: true }`. Leaves complex/wrapped configs untouched.
 */
export function addStaticExport(name: string, text: string): StaticExportEditResult {
  if (/\boutput\s*:\s*['"`]export['"`]/.test(text)) {
    return { edited: false, reason: "already-enabled" };
  }
  if (/\bimages\s*:/.test(text)) {
    return {
      edited: false,
      reason: `${name} already defines an images config. Add output: "export" and images: { unoptimized: true } by hand.`,
    };
  }
  const headerRe =
    /((?:const\s+nextConfig(?:\s*:\s*NextConfig)?\s*=\s*\{)|(?:module\.exports\s*=\s*\{)|(?:export\s+default\s*\{))/;
  const m = text.match(headerRe);
  if (!m || m.index === undefined) {
    return {
      edited: false,
      reason: `${name} uses a wrapper/function shape. Add output: "export" and images: { unoptimized: true } by hand.`,
    };
  }

  const insertAt = m.index + m[0].length;
  const rest = text.slice(insertAt);
  const isEmpty = /^\s*\}/.test(rest);
  const insertion = isEmpty
    ? `\n  output: "export",\n  images: { unoptimized: true },\n`
    : `\n  output: "export",\n  images: { unoptimized: true },`;

  return {
    edited: true,
    content: `${text.slice(0, insertAt)}${insertion}${rest}`,
  };
}

/**
 * Chooses "assets" unless an existing assets/ folder contains non-icon web files
 * (common in plain HTML / Vite sites), in which case falls back to "resources".
 */
export function chooseAssetDir(root: string[], assetFiles: string[] | undefined): "assets" | "resources" {
  if (!root.includes("assets/")) return "assets";
  const files = assetFiles ?? [];
  if (files.length === 0) return "assets";
  const hasCapIcons = files.some((f) => /^(logo|icon-only|icon-foreground|icon-background|splash)(-dark)?\.(png|jpe?g|svg)$/i.test(f));
  return hasCapIcons ? "assets" : "resources";
}
