// Pure classification of any web app repo into an AppKind, suggested webDir,
// build command, and server-side blockers (no I/O).

import { parsePubspec } from "./flutter.js";
import { buildCommandFor, type PackageManager } from "./generate.js";

export type AppKind =
  | "flutter"
  | "capacitor"
  | "capacitor-config-only"
  | "web-build"
  | "static-html"
  | "custom-web"
  | "needs-server"
  | "unknown";

export type Framework =
  | "flutter"
  | "next"
  | "vite"
  | "angular"
  | "create-react-app"
  | "vue-cli"
  | "sveltekit"
  | "astro"
  | "nuxt"
  | "hugo"
  | "jekyll"
  | "eleventy"
  | "static-html"
  | "other";

export interface SourceFile {
  path: string;
  text: string;
}

export interface AppKindSnapshot {
  root: string[];
  /** Recursive relative paths in the app directory (e.g. "app/api/x/route.ts"). */
  tree?: string[];
  treeTruncated?: boolean;
  packageJson?: string;
  pubspecYaml?: string;
  capacitorConfig?: { name: string; text: string };
  nextConfig?: { name: string; text: string };
  viteConfig?: { name: string; text: string };
  angularJson?: string;
  svelteConfig?: { name: string; text: string };
  astroConfig?: { name: string; text: string };
  nuxtConfig?: { name: string; text: string };
  /** Up to 40 source files under app/, src/app/, pages/, src/pages/ for Next.js scanning. */
  nextSourceFiles?: SourceFile[];
  nextSourceTotal?: number;
  /** Optional requirements.txt / Gemfile / composer.json / go.mod for non-JS server detection. */
  nonJsManifests?: Record<string, string>;
}

export interface AppKindResult {
  kind: AppKind;
  framework: Framework;
  webDir?: string;
  buildCommand?: string;
  serverBlockers: string[];
  nextWarnings: string[];
  scannedNextFiles?: { scanned: number; total: number };
}

interface PackageJson {
  scripts?: Record<string, unknown>;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

function parseJson(text: string | undefined): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function dep(p: PackageJson, name: string): string | undefined {
  const v = p.dependencies?.[name] ?? p.devDependencies?.[name];
  return typeof v === "string" ? v : undefined;
}

function extractViteOutDir(text: string | undefined): string {
  if (!text) return "dist";
  const m = text.match(/\boutDir\s*:\s*(['"`])([^'"`]+)\1/);
  return m ? m[2].replace(/^\.\//, "").replace(/\/$/, "") : "dist";
}

function extractAngularOutDir(angularJsonText: string | undefined): string {
  const parsed = parseJson(angularJsonText);
  if (!parsed || typeof parsed.projects !== "object" || !parsed.projects) return "dist";
  const projects = parsed.projects as Record<string, Record<string, unknown>>;
  const defaultName =
    typeof parsed.defaultProject === "string" ? parsed.defaultProject : Object.keys(projects)[0];
  const proj = defaultName ? projects[defaultName] : undefined;
  const architect = (proj?.architect ?? proj?.targets) as Record<string, Record<string, unknown>> | undefined;
  const build = architect?.build;
  const builder = typeof build?.builder === "string" ? build.builder : "";
  const options = build?.options as Record<string, unknown> | undefined;
  const outputPath = options?.outputPath;
  const isApplicationBuilder =
    builder === "@angular/build:application" || builder === "@angular-devkit/build-angular:application";

  if (typeof outputPath === "string") {
    const clean = outputPath.replace(/\/$/, "");
    return isApplicationBuilder ? `${clean}/browser` : clean;
  }
  if (outputPath && typeof outputPath === "object") {
    const obj = outputPath as Record<string, unknown>;
    const base = typeof obj.base === "string" ? obj.base.replace(/\/$/, "") : "dist";
    const browser = typeof obj.browser === "string" ? obj.browser.replace(/^\/|\/$/g, "") : "browser";
    return browser ? `${base}/${browser}` : base;
  }
  return "dist";
}

function extractSveltePagesDir(text: string | undefined): string {
  if (!text) return "build";
  const m = text.match(/\bpages\s*:\s*(['"`])([^'"`]+)\1/);
  return m ? m[2].replace(/^\.\//, "").replace(/\/$/, "") : "build";
}

export function scanNextStaticExport(s: AppKindSnapshot): {
  blockers: string[];
  warnings: string[];
  scanned?: { scanned: number; total: number };
} {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const tree = s.tree ?? [];

  // Check middleware / proxy at root or src/
  for (const path of tree) {
    if (/^(src\/)?(middleware|proxy)\.(ts|tsx|js|jsx|mjs|cjs)$/.test(path)) {
      blockers.push(`${path} (middleware/proxy doesn't run in a static export)`);
    }
    if (/^(src\/)?pages\/api\//.test(path)) {
      blockers.push(`${path} (Pages API route requires a server)`);
    }
  }

  // Check next.config.*
  const cfg = s.nextConfig?.text ?? "";
  if (/\bcacheComponents\s*:\s*true\b/.test(cfg) || /\bpartialPrefetching\s*:\s*true\b/.test(cfg)) {
    blockers.push(`${s.nextConfig?.name ?? "next.config"} enables cacheComponents/partialPrefetching`);
  }
  if (/\b(rewrites|redirects|headers)\s*\(/.test(cfg) || /\b(rewrites|redirects|headers)\s*:/.test(cfg)) {
    warnings.push(
      `${s.nextConfig?.name ?? "next.config"} defines rewrites, redirects, or headers — these don't run inside a Capacitor app.`,
    );
  }

  // Scan Next.js source files
  const files = s.nextSourceFiles ?? [];
  const total = s.nextSourceTotal ?? files.length;

  for (const f of files) {
    const t = f.text;
    if (/['"]use server['"]/.test(t)) {
      blockers.push(`${f.path} uses "use server" (Server Actions require a server)`);
    }
    if (/from\s+['"]next\/headers['"]/.test(t) && /\b(cookies|headers|draftMode)\s*\(/.test(t)) {
      blockers.push(`${f.path} calls cookies()/headers()/draftMode() from next/headers`);
    }
    if (/\b(revalidatePath|revalidateTag)\s*\(/.test(t)) {
      blockers.push(`${f.path} uses revalidatePath/revalidateTag`);
    }
    if (/export\s+const\s+revalidate\s*=\s*\d+/.test(t)) {
      blockers.push(`${f.path} sets numeric ISR revalidate`);
    }
    if (/export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/.test(t)) {
      blockers.push(`${f.path} sets dynamic = 'force-dynamic'`);
    }

    // Dynamic segment [x] page without generateStaticParams
    if (
      /^(src\/)?app\/.*\[[^\]]+\].*\/page\.(ts|tsx|js|jsx|mjs)$/.test(f.path) &&
      !/\bgenerateStaticParams\b/.test(t)
    ) {
      blockers.push(`${f.path} is a dynamic route without generateStaticParams()`);
    }

    // App Router route handlers
    if (/^(src\/)?app\/.*\/route\.(ts|tsx|js|jsx|mjs)$/.test(f.path)) {
      const methods = [...t.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map(
        (m) => m[1],
      );
      const nonGet = methods.filter((m) => m !== "GET");
      if (nonGet.length > 0) {
        blockers.push(`${f.path} exports ${nonGet.join(", ")} route handler(s)`);
      } else if (methods.includes("GET")) {
        // Check if GET takes a request argument
        if (/export\s+(?:async\s+)?function\s+GET\s*\(\s*[^)\s]/.test(t) || /export\s+const\s+GET\s*=\s*(?:async\s*)?\(\s*[^)\s]/.test(t)) {
          blockers.push(`${f.path} has a GET handler that reads the Request object`);
        }
      }
    }
  }

  return {
    blockers: [...new Set(blockers)],
    warnings,
    scanned: total > 0 ? { scanned: files.length, total } : undefined,
  };
}

function detectNonJsServer(s: AppKindSnapshot): string[] {
  const blockers: string[] = [];
  const manifests = s.nonJsManifests ?? {};

  if (s.root.includes("manage.py")) {
    blockers.push("manage.py (Django server app)");
  }
  const py = `${manifests["requirements.txt"] ?? ""}\n${manifests["pyproject.toml"] ?? ""}`.toLowerCase();
  if (/\b(django|flask|fastapi|uvicorn|gunicorn)\b/.test(py)) {
    blockers.push("Python web framework (Django/Flask/FastAPI)");
  }
  const gemfile = (manifests["Gemfile"] ?? "").toLowerCase();
  if (/\brails\b/.test(gemfile)) {
    blockers.push("Gemfile (Ruby on Rails server app)");
  }
  const composer = (manifests["composer.json"] ?? "").toLowerCase();
  if (/\blaravel\/framework\b/.test(composer)) {
    blockers.push("composer.json (Laravel server app)");
  }
  const goMod = manifests["go.mod"] ?? "";
  if (goMod && s.root.includes("main.go")) {
    blockers.push("go.mod + main.go (Go server app)");
  }
  return blockers;
}

export function classifyApp(s: AppKindSnapshot, packageManager: PackageManager): AppKindResult {
  const pubspec = parsePubspec(s.pubspecYaml);
  if (pubspec?.isFlutter) {
    return {
      kind: "flutter",
      framework: "flutter",
      buildCommand: "flutter build",
      serverBlockers: [],
      nextWarnings: [],
    };
  }

  const pkg = parseJson(s.packageJson) as PackageJson | null;
  const p = pkg ?? {};
  const hasCapPkg = Boolean(dep(p, "@capacitor/core") || dep(p, "@capacitor/cli"));
  const hasCapConfig = Boolean(s.capacitorConfig);
  const pmBuild = buildCommandFor(packageManager);

  // Detect framework first (used both for Capacitor and non-Capacitor apps)
  let framework: Framework = "other";
  let webDir: string | undefined;
  let buildCommand: string | undefined;
  let serverBlockers: string[] = [];
  let nextWarnings: string[] = [];
  let scannedNextFiles: { scanned: number; total: number } | undefined;

  if (pkg) {
    if (dep(p, "next")) {
      framework = "next";
      webDir = "out";
      buildCommand = pmBuild;
      const scan = scanNextStaticExport(s);
      serverBlockers = scan.blockers;
      nextWarnings = scan.warnings;
      scannedNextFiles = scan.scanned;
    } else if (dep(p, "@sveltejs/kit")) {
      framework = "sveltekit";
      buildCommand = pmBuild;
      if (dep(p, "@sveltejs/adapter-static")) {
        webDir = extractSveltePagesDir(s.svelteConfig?.text);
      } else {
        serverBlockers.push("SvelteKit without @sveltejs/adapter-static requires a server");
      }
    } else if (dep(p, "astro")) {
      framework = "astro";
      webDir = "dist";
      buildCommand = pmBuild;
      if (s.astroConfig && /\boutput\s*:\s*['"`]server['"`]/.test(s.astroConfig.text)) {
        serverBlockers.push(`${s.astroConfig.name} sets output: "server"`);
      }
    } else if (dep(p, "nuxt")) {
      framework = "nuxt";
      webDir = ".output/public";
      const hasGenerate = typeof p.scripts?.generate === "string";
      buildCommand = hasGenerate
        ? packageManager === "yarn" || packageManager === "yarn-berry"
          ? "yarn generate"
          : `${packageManager === "none" ? "npm" : packageManager} run generate`
        : "npx nuxi generate";
      if (s.nuxtConfig && /\bssr\s*:\s*true\b/.test(s.nuxtConfig.text) && !hasGenerate) {
        serverBlockers.push(`${s.nuxtConfig.name} has ssr: true and no generate script`);
      }
    } else if (dep(p, "@angular/core")) {
      framework = "angular";
      webDir = extractAngularOutDir(s.angularJson);
      buildCommand = pmBuild;
    } else if (dep(p, "react-scripts")) {
      framework = "create-react-app";
      webDir = "build";
      buildCommand = pmBuild;
    } else if (dep(p, "@vue/cli-service")) {
      framework = "vue-cli";
      webDir = "dist";
      buildCommand = pmBuild;
    } else if (dep(p, "vite")) {
      framework = "vite";
      webDir = extractViteOutDir(s.viteConfig?.text);
      buildCommand = pmBuild;
    } else if (dep(p, "@11ty/eleventy")) {
      framework = "eleventy";
      webDir = "_site";
      buildCommand = typeof p.scripts?.build === "string" ? pmBuild : "npx @11ty/eleventy";
    } else {
      // Check for server-only Node frameworks without a static frontend build
      const serverDeps = ["express", "fastify", "koa", "hono", "@nestjs/core"].filter((d) => dep(p, d));
      const hasBuild = typeof p.scripts?.build === "string";
      if (serverDeps.length > 0 && !hasBuild) {
        serverBlockers.push(`Server framework (${serverDeps.join(", ")}) with no static build script`);
      } else if (dep(p, "@remix-run/node") || dep(p, "@react-router/node")) {
        serverBlockers.push("Remix / React Router server build requires a Node server");
      }
    }
  } else {
    // No package.json: check static generators, plain HTML, or non-JS server frameworks
    if (s.root.includes("hugo.toml") || s.root.includes("hugo.yaml") || s.root.includes("hugo.json")) {
      framework = "hugo";
      webDir = "public";
      buildCommand = "hugo";
    } else if (s.root.includes("_config.yml") && s.root.includes("Gemfile")) {
      framework = "jekyll";
      webDir = "_site";
      buildCommand = "bundle exec jekyll build";
    } else if (s.root.includes("index.html")) {
      framework = "static-html";
      webDir = "www";
      buildCommand = "node scripts/storeduo-copy-web.mjs";
    } else {
      const staticFolders = ["public", "docs", "site", "www"];
      const tree = s.tree ?? [];
      const found = staticFolders.find((dir) => tree.includes(`${dir}/index.html`));
      if (found) {
        framework = "static-html";
        webDir = found;
        buildCommand = 'echo "No build step"';
      } else {
        serverBlockers = detectNonJsServer(s);
      }
    }
  }

  // Determine AppKind
  let kind: AppKind;
  if (hasCapConfig && hasCapPkg) {
    kind = "capacitor";
  } else if (hasCapConfig && !hasCapPkg) {
    kind = "capacitor-config-only";
  } else if (serverBlockers.length > 0) {
    kind = "needs-server";
  } else if (framework === "static-html") {
    kind = "static-html";
  } else if (framework === "hugo" || framework === "jekyll" || framework === "eleventy") {
    kind = "custom-web";
  } else if (pkg && framework !== "other") {
    kind = "web-build";
  } else if (pkg && typeof p.scripts?.build === "string") {
    kind = "custom-web";
    buildCommand = pmBuild;
  } else {
    kind = "unknown";
  }

  return {
    kind,
    framework,
    webDir,
    buildCommand,
    serverBlockers,
    nextWarnings,
    scannedNextFiles,
  };
}
