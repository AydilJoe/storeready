// Reads what storeduo needs to know about a repo from a snapshot of a few
// of its files. Pure: filesystem reading lives in src/cli/snapshot.ts, so
// this can be tested with plain objects.

import {
  classifyApp,
  type AppKind,
  type AppKindSnapshot,
  type Framework,
  type SourceFile,
} from "./appkind.js";
import { APP_ID_RE } from "./capacitorize.js";
import {
  buildCommandFor,
  defaultOptions,
  type PackageManager,
  type SetupOptions,
} from "./generate.js";
import { detectServiceWorker, parseWebManifest, type PwaInfo } from "./pwa.js";
import { checkStoreReview, type ReviewFinding } from "./review.js";

export type { AppKind, Framework, SourceFile, ReviewFinding, PwaInfo };

export interface RepoSnapshot extends AppKindSnapshot {
  /** File names inside assets/ (or resources/), if either exists. */
  assetFiles?: string[];
  /** File names inside fastlane/, if it exists. */
  fastlaneFiles?: string[];
  /** File names inside .github/workflows/, if it exists. */
  workflowFiles?: string[];
  /** Optional relative subfolder if scanning a monorepo app directory. */
  subdir?: string;
  /** Optional sampled source text for store-review auth checks. */
  sourceSample?: string;
  /** Optional PWA web app manifest (manifest.webmanifest / manifest.json). */
  webManifest?: { path: string; text: string };
  /** Optional index.html content for viewport / safe-area checks. */
  indexHtml?: string;
}

export interface Finding {
  level: "blocker" | "warning" | "ok";
  title: string;
  detail?: string;
}

export interface Detection {
  kind: AppKind;
  appId?: string;
  appName?: string;
  webDir?: string;
  detectedWebDir?: string;
  detectedBuildCommand?: string;
  capacitorConfigFile?: string;
  capacitorVersion?: string;
  framework: Framework;
  nextStaticExport?: boolean;
  version?: string;
  packageManager: PackageManager;
  hasBuildScript: boolean;
  /** Node.js versions the repo's Capacitor CLI accepts, newest last. */
  nodeVersions: SetupOptions["nodeVersion"][];
  serverBlockers: string[];
  /** Parsed PWA manifest and service worker metadata, if detected. */
  pwa?: PwaInfo;
  findings: Finding[];
  reviewFindings: ReviewFinding[];
  /** Options the setup command starts from. */
  suggested: SetupOptions;
}

interface PackageJson {
  name?: unknown;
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
  if (root.includes("package-lock.json")) return "npm";
  if (root.includes("bun.lock") || root.includes("bun.lockb")) return "bun";
  if (root.includes("package.json")) return "npm";
  return "none";
}

export function detect(s: RepoSnapshot): Detection {
  const findings: Finding[] = [];
  const pkg = parsePackageJson(s.packageJson);
  const packageManager = detectPackageManager(s.root);
  const classification = classifyApp(s, packageManager);
  const suggested: SetupOptions = {
    ...defaultOptions(),
    packageManager: packageManager === "none" && classification.kind === "static-html" ? "npm" : packageManager,
    buildCommand: classification.buildCommand ?? buildCommandFor(packageManager),
    ...(s.subdir ? { subdir: s.subdir } : {}),
  };

  if (s.packageJson && !pkg) {
    findings.push({ level: "blocker", title: "package.json couldn't be read", detail: "It isn't valid JSON." });
  } else if (!s.packageJson && classification.kind === "unknown") {
    findings.push({
      level: "blocker",
      title: "No package.json or static web entry found",
      detail: "Point --dir at the web app folder, or provide --build-cmd and --web-dir to storeduo init.",
    });
  }

  if (classification.kind === "needs-server") {
    findings.push({
      level: "blocker",
      title: "This app needs its own server",
      detail: `Found: ${classification.serverBlockers.join("; ")}. A phone app can't run server code locally. Move backend/API logic to a hosted server and keep the frontend static, then check again.`,
    });
  }

  const p = pkg ?? {};
  const capacitorVersion = dep(p, "@capacitor/core") ?? dep(p, "@capacitor/cli");
  const nodeVersions = nodeVersionsFor(dep(p, "@capacitor/cli") ?? capacitorVersion);
  suggested.nodeVersion = nodeVersions[nodeVersions.length - 1];
  const cap = s.capacitorConfig ? readCapacitorConfig(s.capacitorConfig) : {};

  if (classification.kind === "capacitor") {
    findings.push({
      level: "ok",
      title: `Capacitor ${capacitorVersion!.replace(/^[\^~>=<\s]+/, "")} found`,
      detail: `Config: ${s.capacitorConfig!.name}`,
    });
    if (!cap.appId) {
      findings.push({
        level: "blocker",
        title: "No appId in the Capacitor config",
        detail: `Set appId in ${s.capacitorConfig!.name}, for example com.yourname.yourapp. The stores tie the app to it for good.`,
      });
    } else if (!APP_ID_RE.test(cap.appId)) {
      findings.push({
        level: "blocker",
        title: `"${cap.appId}" isn't a valid app ID`,
        detail:
          "Use reverse-domain style: letters, digits and underscores, in at least two parts separated by dots, such as com.yourname.yourapp.",
      });
    } else if (cap.appId.startsWith("com.example") || cap.appId.startsWith("io.ionic.starter")) {
      findings.push({
        level: "warning",
        title: `App ID ${cap.appId} is a placeholder`,
        detail:
          "The stores tie your app to its ID for good, and they refuse example IDs. Change it to your own before the first upload.",
      });
    } else {
      findings.push({ level: "ok", title: `App ID ${cap.appId}` });
    }
  } else if (classification.kind === "capacitor-config-only") {
    findings.push({
      level: "warning",
      title: "Capacitor config found, but packages are missing",
      detail: "Run storeduo init to add @capacitor/core, @capacitor/cli, and platform packages.",
    });
  } else if (
    classification.kind === "web-build" ||
    classification.kind === "static-html" ||
    classification.kind === "custom-web"
  ) {
    findings.push({
      level: "ok",
      title: `Ready to wrap with Capacitor (${classification.framework})`,
      detail: `Run storeduo init to add Capacitor and the GitHub Actions release workflow (detected webDir: ${classification.webDir ?? "custom"}).`,
    });
  }

  const version = typeof p.version === "string" ? p.version : undefined;
  if (pkg && !version && classification.kind === "capacitor") {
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

  const framework = classification.framework;

  let nextStaticExport: boolean | undefined;
  if (framework === "next") {
    nextStaticExport = s.nextConfig ? nextUsesStaticExport(s.nextConfig.text) : false;
    if (!nextStaticExport) {
      findings.push({
        level: classification.kind === "capacitor" ? "blocker" : "warning",
        title: "Next.js isn't set to static export",
        detail:
          'Capacitor wraps static files, so add output: "export" and images: { unoptimized: true } to next.config. storeduo init can add this automatically for standard configs.',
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
    for (const w of classification.nextWarnings) {
      findings.push({ level: "warning", title: "Next.js server config ignored in static export", detail: w });
    }
    if (
      classification.scannedNextFiles &&
      classification.scannedNextFiles.scanned < classification.scannedNextFiles.total
    ) {
      findings.push({
        level: "warning",
        title: `Checked ${classification.scannedNextFiles.scanned} of ${classification.scannedNextFiles.total} Next.js route files`,
        detail: "Review remaining routes manually for Server Actions, dynamic routes, or API handlers.",
      });
    }
  } else if (framework === "vite" && cap.webDir && classification.webDir && cap.webDir.replace(/\/$/, "") !== classification.webDir) {
    findings.push({
      level: "warning",
      title: `webDir is "${cap.webDir}", but Vite builds to "${classification.webDir}"`,
      detail: `Set webDir to ${classification.webDir} in the Capacitor config, unless you changed Vite's build folder.`,
    });
  }

  const hasBuildScript = typeof p.scripts?.build === "string";
  if (pkg && !hasBuildScript && classification.kind === "capacitor") {
    findings.push({
      level: "warning",
      title: "No build script in package.json",
      detail: 'Set --build-cmd to whatever writes your web app into webDir. If it is already plain files, use: echo "No build step".',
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
        "Pass --icon <path-to-1024x1024.png> to storeduo init (or put logo.png in assets/). Without one the app ships with Capacitor's placeholder icon.",
    });
  }
  if (!dep(p, "@capacitor/assets") && pkg && classification.kind === "capacitor") {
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
      detail: "storeduo init will keep it unless you pass --force.",
    });
  }
  if ((s.workflowFiles ?? []).includes("storeduo.yml")) {
    findings.push({
      level: "ok",
      title: "storeduo's workflow is already in this repo",
      detail: "Run storeduo init --force to update it to the latest version.",
    });
  }

  if (s.root.includes(".pnp.cjs")) {
    findings.push({
      level: "blocker",
      title: "Yarn Plug'n'Play isn't supported",
      detail: "Capacitor's tools need a node_modules folder. Set nodeLinker: node-modules in .yarnrc.yml.",
    });
  }

  if (s.treeTruncated) {
    findings.push({
      level: "warning",
      title: "File tree scan was capped",
      detail: "Large repository: some nested files were not inspected automatically.",
    });
  }

  const hasServiceWorker = detectServiceWorker(s.tree ?? [], s.packageJson);
  const pwa = s.webManifest ? parseWebManifest(s.webManifest, hasServiceWorker) ?? undefined : undefined;
  if (pwa) {
    const parts: string[] = [];
    if (pwa.suggestedAppName) parts.push(`name "${pwa.suggestedAppName}"`);
    if (pwa.backgroundColor) parts.push(`background ${pwa.backgroundColor}`);
    if (pwa.themeColor) parts.push(`theme ${pwa.themeColor}`);
    if (pwa.largestIcon) {
      parts.push(`icon ${pwa.largestIcon.src}${pwa.largestIcon.sizes ? ` (${pwa.largestIcon.sizes})` : ""}`);
    }
    findings.push({
      level: "ok",
      title: `PWA manifest found (${pwa.manifestPath})`,
      detail: parts.length ? `Detected ${parts.join(", ")}.` : undefined,
    });
  }

  const reviewFindings = checkStoreReview({
    kind: classification.kind,
    packageJson: s.packageJson,
    tree: s.tree,
    sourceSample: s.sourceSample,
    indexHtml: s.indexHtml,
    hasServiceWorker,
  });

  return {
    kind: classification.kind,
    appId: cap.appId,
    appName: cap.appName ?? pwa?.suggestedAppName,
    webDir: cap.webDir,
    detectedWebDir: classification.webDir,
    detectedBuildCommand: classification.buildCommand,
    capacitorConfigFile: s.capacitorConfig?.name,
    capacitorVersion,
    framework,
    nextStaticExport,
    version,
    packageManager,
    hasBuildScript,
    nodeVersions,
    serverBlockers: classification.serverBlockers,
    ...(pwa ? { pwa } : {}),
    findings,
    reviewFindings,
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
