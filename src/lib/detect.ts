// Reads what storeduo needs to know about a repo from a snapshot of a few
// of its files. Pure: the GitHub calls that build the snapshot live in
// github.ts, so this can be tested with plain objects.

import { buildCommandFor, type PackageManager, type SetupOptions, defaultOptions } from "./generate";

export interface RepoSnapshot {
  /** Names at the repo root; folders end in "/". */
  root: string[];
  packageJson?: string;
  capacitorConfig?: { name: string; text: string };
  nextConfig?: { name: string; text: string };
  /** File names inside assets/ (or resources/), if either exists. */
  assetFiles?: string[];
  /** File names inside fastlane/, if it exists. */
  fastlaneFiles?: string[];
  /** File names inside .github/workflows/, if it exists. */
  workflowFiles?: string[];
}

export type Framework = "next" | "vite" | "angular" | "create-react-app" | "vue-cli" | "other";

export interface Finding {
  level: "blocker" | "warning" | "ok";
  title: string;
  detail?: string;
}

export interface Detection {
  appId?: string;
  appName?: string;
  webDir?: string;
  capacitorConfigFile?: string;
  capacitorVersion?: string;
  framework: Framework;
  nextStaticExport?: boolean;
  version?: string;
  packageManager: PackageManager;
  hasBuildScript: boolean;
  /** Node.js versions the repo's Capacitor CLI accepts, newest last. */
  nodeVersions: SetupOptions["nodeVersion"][];
  findings: Finding[];
  /** Options the setup form starts from. */
  suggested: SetupOptions;
}

interface PackageJson {
  version?: unknown;
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

function parsePackageJson(text: string | undefined): PackageJson | null {
  if (!text) return null;
  try {
    const p = JSON.parse(text);
    return p && typeof p === "object" ? (p as PackageJson) : null;
  } catch {
    return null;
  }
}

function dep(p: PackageJson, name: string): string | undefined {
  const v = p.dependencies?.[name] ?? p.devDependencies?.[name];
  return typeof v === "string" ? v : undefined;
}

/** Reads appId / appName / webDir from capacitor.config.json, .ts or .js. */
export function readCapacitorConfig(file: { name: string; text: string }): {
  appId?: string;
  appName?: string;
  webDir?: string;
} {
  if (file.name.endsWith(".json")) {
    try {
      const c = JSON.parse(file.text);
      const s = (v: unknown) => (typeof v === "string" ? v : undefined);
      return { appId: s(c.appId), appName: s(c.appName), webDir: s(c.webDir) };
    } catch {
      return {};
    }
  }
  // .ts / .js: not executed here, so read the plain string literals.
  const pick = (key: string) => {
    const m = file.text.match(new RegExp(`\\b${key}\\s*:\\s*(['"\`])([^'"\`]+)\\1`));
    return m ? m[2] : undefined;
  };
  return { appId: pick("appId"), appName: pick("appName"), webDir: pick("webDir") };
}

/** True when next.config sets output: 'export'. */
export function nextUsesStaticExport(text: string): boolean {
  return /\boutput\s*:\s*['"`]export['"`]/.test(text);
}

export function detectPackageManager(root: string[]): PackageManager {
  if (root.includes("pnpm-lock.yaml")) return "pnpm";
  if (root.includes("yarn.lock")) return root.includes(".yarnrc.yml") ? "yarn-berry" : "yarn";
  return "npm";
}

const APP_ID_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export function detect(s: RepoSnapshot): Detection {
  const findings: Finding[] = [];
  const pkg = parsePackageJson(s.packageJson);
  const packageManager = detectPackageManager(s.root);
  const suggested: SetupOptions = { ...defaultOptions(), packageManager, buildCommand: buildCommandFor(packageManager) };

  if (!s.packageJson) {
    findings.push({
      level: "blocker",
      title: "No package.json at the top of the repo",
      detail: "storeduo works with a web app whose package.json sits at the repo root. Apps inside a subfolder aren't supported yet.",
    });
  } else if (!pkg) {
    findings.push({ level: "blocker", title: "package.json couldn't be read", detail: "It isn't valid JSON." });
  }

  const p = pkg ?? {};
  const capacitorVersion = dep(p, "@capacitor/core") ?? dep(p, "@capacitor/cli");
  const nodeVersions = nodeVersionsFor(dep(p, "@capacitor/cli") ?? capacitorVersion);
  suggested.nodeVersion = nodeVersions[nodeVersions.length - 1];
  const cap = s.capacitorConfig ? readCapacitorConfig(s.capacitorConfig) : {};

  if (!s.capacitorConfig || !capacitorVersion) {
    findings.push({
      level: "blocker",
      title: "Capacitor isn't set up yet",
      detail:
        "Add it first: npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios, then npx cap init. That creates capacitor.config, which holds your app ID.",
    });
  } else {
    findings.push({
      level: "ok",
      title: `Capacitor ${capacitorVersion.replace(/^[\^~>=<\s]+/, "")} found`,
      detail: `Config: ${s.capacitorConfig.name}`,
    });
    if (!cap.appId) {
      findings.push({
        level: "blocker",
        title: "No appId in the Capacitor config",
        detail: `Set appId in ${s.capacitorConfig.name}, for example com.yourname.yourapp. The stores tie the app to it for good.`,
      });
    } else if (!APP_ID_RE.test(cap.appId)) {
      findings.push({
        level: "blocker",
        title: `"${cap.appId}" isn't a valid app ID`,
        detail: "Use reverse-domain style: letters, digits and underscores, in at least two parts separated by dots, such as com.yourname.yourapp.",
      });
    } else if (cap.appId.startsWith("com.example") || cap.appId.startsWith("io.ionic.starter")) {
      findings.push({
        level: "warning",
        title: `App ID ${cap.appId} is a placeholder`,
        detail: "The stores tie your app to its ID for good, and they refuse example IDs. Change it to your own before the first upload.",
      });
    } else {
      findings.push({ level: "ok", title: `App ID ${cap.appId}` });
    }
  }

  const version = typeof p.version === "string" ? p.version : undefined;
  if (pkg && !version) {
    findings.push({
      level: "blocker",
      title: "package.json has no version",
      detail: 'Add "version": "1.0.0". The stores show it, and each release must raise it.',
    });
  } else if (version && !/^\d+\.\d+\.\d+$/.test(version)) {
    findings.push({
      level: "blocker",
      title: `Version "${version}" won't work in the stores`,
      detail: "Use three numbers, such as 1.0.0. Apple refuses letters and suffixes like -beta.",
    });
  }

  // Framework
  let framework: Framework = "other";
  if (dep(p, "next")) framework = "next";
  else if (dep(p, "@angular/core")) framework = "angular";
  else if (dep(p, "react-scripts")) framework = "create-react-app";
  else if (dep(p, "@vue/cli-service")) framework = "vue-cli";
  else if (dep(p, "vite")) framework = "vite";

  let nextStaticExport: boolean | undefined;
  if (framework === "next") {
    nextStaticExport = s.nextConfig ? nextUsesStaticExport(s.nextConfig.text) : false;
    if (!nextStaticExport) {
      findings.push({
        level: "blocker",
        title: "Next.js isn't set to static export",
        detail:
          "Capacitor wraps static files, so add output: 'export' to next.config. API routes, server rendering and server actions don't run inside the app: call a hosted backend for those.",
      });
    } else if (cap.webDir && cap.webDir.replace(/\/$/, "") !== "out") {
      findings.push({
        level: "warning",
        title: `webDir is "${cap.webDir}", but Next.js exports to "out"`,
        detail: "Set webDir to out in the Capacitor config, unless you changed Next.js's output folder.",
      });
    } else {
      findings.push({ level: "ok", title: "Next.js static export is on" });
    }
  } else if (framework === "vite" && cap.webDir && cap.webDir.replace(/\/$/, "") !== "dist") {
    findings.push({
      level: "warning",
      title: `webDir is "${cap.webDir}", but Vite builds to "dist"`,
      detail: "Set webDir to dist in the Capacitor config, unless you changed Vite's build folder.",
    });
  }

  const hasBuildScript = typeof p.scripts?.build === "string";
  if (pkg && !hasBuildScript) {
    findings.push({
      level: "warning",
      title: "No build script in package.json",
      detail: "Set the build command below to whatever writes your web app into webDir. If it's already plain files, use: echo nothing to build.",
    });
  }

  // Native folders
  suggested.androidCommitted = s.root.includes("android/");
  suggested.iosCommitted = s.root.includes("ios/");
  if (suggested.androidCommitted || suggested.iosCommitted) {
    findings.push({
      level: "ok",
      title: "Native project committed",
      detail: "The workflow will sync your committed android/ or ios/ folder instead of generating a fresh one.",
    });
  }

  // Icons
  const assets = s.assetFiles ?? [];
  const hasIcon = assets.some((f) => /^(icon-only|icon|logo)\.(png|jpe?g|svg)$/i.test(f));
  if (!hasIcon) {
    findings.push({
      level: "warning",
      title: "No app icon found",
      detail:
        "Put a 1024 × 1024 icon-only.png (and a 2732 × 2732 splash.png) in an assets/ folder. Without them the app ships with Capacitor's placeholder icon.",
    });
  }
  if (!dep(p, "@capacitor/assets") && pkg) {
    findings.push({
      level: "warning",
      title: "@capacitor/assets isn't in your dev dependencies",
      detail: "Add it with npm install -D @capacitor/assets so every build uses the same version of the icon tool.",
    });
  }

  if ((s.fastlaneFiles ?? []).includes("Fastfile")) {
    findings.push({
      level: "warning",
      title: "You already have a fastlane/Fastfile",
      detail: "The pull request replaces it for iOS. Check the diff before merging.",
    });
  }
  if ((s.workflowFiles ?? []).includes("storeduo.yml")) {
    findings.push({
      level: "ok",
      title: "storeduo's workflow is already in this repo",
      detail: "A new pull request updates it to the latest version.",
    });
  }

  if (s.root.includes(".pnp.cjs")) {
    findings.push({
      level: "blocker",
      title: "Yarn Plug'n'Play isn't supported",
      detail: "Capacitor's tools need a node_modules folder. Set nodeLinker: node-modules in .yarnrc.yml.",
    });
  }

  return {
    appId: cap.appId,
    appName: cap.appName,
    webDir: cap.webDir,
    capacitorConfigFile: s.capacitorConfig?.name,
    capacitorVersion,
    framework,
    nextStaticExport,
    version,
    packageManager,
    hasBuildScript,
    nodeVersions,
    findings,
    suggested,
  };
}

/**
 * The Capacitor CLI exits on a Node.js older than its engines field:
 * 9 needs 24, 8 needs 22, 7 needs 20 (so 22 or 24 here). An unreadable
 * range, such as "latest", means the newest Capacitor.
 */
export function nodeVersionsFor(capacitorRange: string | undefined): SetupOptions["nodeVersion"][] {
  const major = Number(capacitorRange?.match(/\d+/)?.[0]);
  return Number.isFinite(major) && major <= 8 ? ["22", "24"] : ["24"];
}

export function hasBlockers(d: Detection): boolean {
  return d.findings.some((f) => f.level === "blocker");
}
