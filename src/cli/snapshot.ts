// Reads a local project directory into a RepoSnapshot for pure detect().

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { RepoSnapshot, SourceFile } from "../lib/detect.js";

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".output",
  "out",
  "android",
  "ios",
  "coverage",
  ".turbo",
  ".vercel",
]);

const MAX_TREE_ENTRIES = 2000;
const MAX_NEXT_SOURCE_FILES = 40;
const MAX_SOURCE_BYTES = 100 * 1024;

function readTextIfSmall(path: string, maxBytes = MAX_SOURCE_BYTES): string | undefined {
  try {
    const st = statSync(path);
    if (!st.isFile() || st.size > maxBytes) return undefined;
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function listDirNames(dir: string): string[] | undefined {
  try {
    return readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  } catch {
    return undefined;
  }
}

function listFilesOnly(dir: string): string[] | undefined {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => e.name);
  } catch {
    return undefined;
  }
}

function readFirstConfig(appDir: string, names: string[]): { name: string; text: string } | undefined {
  for (const name of names) {
    const text = readTextIfSmall(join(appDir, name));
    if (text !== undefined) return { name, text };
  }
  return undefined;
}

/** Walks upwards from startDir to locate the enclosing .git directory, if any. */
export function findGitRoot(startDir: string): string | undefined {
  let cur = resolve(startDir);
  while (true) {
    if (existsSync(join(cur, ".git"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) return undefined;
    cur = parent;
  }
}

export interface LocalSnapshotResult {
  appDir: string;
  gitRoot: string;
  subdir?: string;
  snapshot: RepoSnapshot;
}

export function readLocalSnapshot(targetDir: string): LocalSnapshotResult {
  const appDir = resolve(targetDir);
  const gitRoot = findGitRoot(appDir) ?? appDir;
  const rel = relative(gitRoot, appDir).replace(/\\/g, "/");
  const subdir = rel && !rel.startsWith("..") ? rel : undefined;

  const root = listDirNames(appDir) ?? [];

  // Walk tree (capped)
  const tree: string[] = [];
  let treeTruncated = false;

  function walk(dir: string, prefix: string): void {
    if (tree.length >= MAX_TREE_ENTRIES) {
      treeTruncated = true;
      return;
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (tree.length >= MAX_TREE_ENTRIES) {
        treeTruncated = true;
        return;
      }
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
      } else if (entry.isFile()) {
        tree.push(prefix ? `${prefix}/${entry.name}` : entry.name);
      }
    }
  }
  walk(appDir, "");

  const packageJson = readTextIfSmall(join(appDir, "package.json"), 512 * 1024);
  const capacitorConfig = readFirstConfig(appDir, [
    "capacitor.config.json",
    "capacitor.config.ts",
    "capacitor.config.js",
  ]);
  const nextConfig = readFirstConfig(appDir, [
    "next.config.ts",
    "next.config.mjs",
    "next.config.js",
    "next.config.cjs",
  ]);
  const viteConfig = readFirstConfig(appDir, [
    "vite.config.ts",
    "vite.config.mts",
    "vite.config.js",
    "vite.config.mjs",
  ]);
  const angularJson = readTextIfSmall(join(appDir, "angular.json"), 512 * 1024);
  const svelteConfig = readFirstConfig(appDir, ["svelte.config.js", "svelte.config.ts", "svelte.config.mjs"]);
  const astroConfig = readFirstConfig(appDir, ["astro.config.mjs", "astro.config.ts", "astro.config.js"]);
  const nuxtConfig = readFirstConfig(appDir, ["nuxt.config.ts", "nuxt.config.js", "nuxt.config.mjs"]);

  // Next.js source files (up to 40)
  const nextCandidates = tree.filter((p) =>
    /^(src\/)?(app|pages)\/.*\.(ts|tsx|js|jsx|mjs)$/.test(p),
  );
  const nextSourceFiles: SourceFile[] = [];
  for (const relPath of nextCandidates.slice(0, MAX_NEXT_SOURCE_FILES)) {
    const text = readTextIfSmall(join(appDir, relPath));
    if (text !== undefined) {
      nextSourceFiles.push({ path: relPath, text });
    }
  }

  // Non-JS manifests for server detection
  const nonJsManifests: Record<string, string> = {};
  for (const name of ["requirements.txt", "pyproject.toml", "Gemfile", "composer.json", "go.mod"]) {
    const text = readTextIfSmall(join(appDir, name));
    if (text !== undefined) nonJsManifests[name] = text;
  }

  // Asset files: check assets/ and resources/
  const assetFiles = listFilesOnly(join(appDir, "assets")) ?? listFilesOnly(join(appDir, "resources"));
  const fastlaneFiles = listFilesOnly(join(appDir, "fastlane"));
  const workflowFiles = listFilesOnly(join(gitRoot, ".github", "workflows"));

  // Sample a few source files for supabase auth.* and Capacitor SW guard checks
  let sourceSample = "";
  const sampleFiles = tree.filter((p) => /\.(ts|tsx|js|jsx|vue|svelte)$/.test(p)).slice(0, 15);
  for (const f of sampleFiles) {
    const t = readTextIfSmall(join(appDir, f), 32 * 1024);
    if (t) sourceSample += `\n${t}`;
  }

  // PWA web app manifest
  const manifestCandidates = [
    "manifest.webmanifest",
    "manifest.json",
    "site.webmanifest",
    "public/manifest.webmanifest",
    "public/manifest.json",
    "public/site.webmanifest",
    "static/manifest.webmanifest",
    "static/manifest.json",
    "app/manifest.webmanifest",
    "app/manifest.json",
    "src/manifest.webmanifest",
    "src/manifest.json",
  ];
  let webManifest: { path: string; text: string } | undefined;
  for (const relPath of manifestCandidates) {
    const text = readTextIfSmall(join(appDir, relPath), 64 * 1024);
    if (text !== undefined) {
      webManifest = { path: relPath, text };
      break;
    }
  }

  // index.html for viewport-fit=cover / safe-area checks
  let indexHtml: string | undefined;
  for (const relPath of ["index.html", "public/index.html", "src/index.html", "app/index.html"]) {
    const text = readTextIfSmall(join(appDir, relPath), 32 * 1024);
    if (text !== undefined) {
      indexHtml = text;
      break;
    }
  }

  // Flutter project files (if present)
  const pubspecYaml = readTextIfSmall(join(appDir, "pubspec.yaml"), 256 * 1024);
  const androidBuildGradle = pubspecYaml
    ? readFirstConfig(appDir, ["android/app/build.gradle.kts", "android/app/build.gradle"])
    : undefined;
  const androidManifest = pubspecYaml
    ? readTextIfSmall(join(appDir, "android/app/src/main/AndroidManifest.xml"), 128 * 1024)
    : undefined;
  const iosPbxproj = pubspecYaml
    ? readTextIfSmall(join(appDir, "ios/Runner.xcodeproj/project.pbxproj"), 512 * 1024)
    : undefined;
  const iosInfoPlist = pubspecYaml
    ? readTextIfSmall(join(appDir, "ios/Runner/Info.plist"), 128 * 1024)
    : undefined;
  const fvmrc = pubspecYaml ? readTextIfSmall(join(appDir, ".fvmrc"), 16 * 1024) : undefined;

  return {
    appDir,
    gitRoot,
    subdir,
    snapshot: {
      root,
      tree,
      treeTruncated,
      packageJson,
      pubspecYaml,
      capacitorConfig,
      nextConfig,
      viteConfig,
      angularJson,
      svelteConfig,
      astroConfig,
      nuxtConfig,
      nextSourceFiles,
      nextSourceTotal: nextCandidates.length,
      nonJsManifests,
      assetFiles,
      fastlaneFiles,
      workflowFiles,
      subdir,
      sourceSample: sourceSample || undefined,
      webManifest,
      indexHtml,
      androidBuildGradle,
      androidManifest,
      iosPbxproj,
      iosInfoPlist,
      fvmrc,
    },
  };
}
