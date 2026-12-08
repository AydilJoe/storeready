import { describe, expect, it } from "vitest";
import { classifyApp, type AppKindSnapshot } from "../src/lib/appkind.js";

const pkg = (p: Record<string, unknown>) => JSON.stringify({ name: "app", version: "1.0.0", ...p });

describe("classifyApp", () => {
  it("classifies Vite with custom outDir", () => {
    const res = classifyApp(
      {
        root: ["package.json", "vite.config.ts"],
        packageJson: pkg({ scripts: { build: "vite build" }, devDependencies: { vite: "^7" } }),
        viteConfig: { name: "vite.config.ts", text: `export default { build: { outDir: "build-web" } };` },
      },
      "npm",
    );
    expect(res.kind).toBe("web-build");
    expect(res.framework).toBe("vite");
    expect(res.webDir).toBe("build-web");
  });

  it("classifies Angular application builder outputPath", () => {
    const res = classifyApp(
      {
        root: ["package.json", "angular.json"],
        packageJson: pkg({ scripts: { build: "ng build" }, dependencies: { "@angular/core": "^19" } }),
        angularJson: JSON.stringify({
          projects: {
            web: {
              architect: {
                build: {
                  builder: "@angular/build:application",
                  options: { outputPath: "dist/web" },
                },
              },
            },
          },
        }),
      },
      "npm",
    );
    expect(res.kind).toBe("web-build");
    expect(res.framework).toBe("angular");
    expect(res.webDir).toBe("dist/web/browser");
  });

  it("classifies Next.js static-exportable vs needs-server", () => {
    const base: AppKindSnapshot = {
      root: ["package.json", "next.config.ts"],
      packageJson: pkg({ scripts: { build: "next build" }, dependencies: { next: "^16" } }),
      nextConfig: { name: "next.config.ts", text: "export default {};" },
    };
    expect(classifyApp(base, "npm").kind).toBe("web-build");

    const withServer = classifyApp(
      {
        ...base,
        tree: ["app/api/users/route.ts", "middleware.ts"],
        nextSourceFiles: [
          { path: "app/api/users/route.ts", text: "export async function POST() { return new Response('ok'); }" },
          { path: "app/actions.ts", text: "'use server'; export async function save() {}" },
        ],
      },
      "npm",
    );
    expect(withServer.kind).toBe("needs-server");
    expect(withServer.serverBlockers.length).toBeGreaterThanOrEqual(3);
  });

  it("classifies SvelteKit static vs server adapter", () => {
    const staticSk = classifyApp(
      {
        root: ["package.json"],
        packageJson: pkg({
          scripts: { build: "vite build" },
          devDependencies: { "@sveltejs/kit": "^2", "@sveltejs/adapter-static": "^3" },
        }),
      },
      "pnpm",
    );
    expect(staticSk.kind).toBe("web-build");
    expect(staticSk.webDir).toBe("build");

    const serverSk = classifyApp(
      {
        root: ["package.json"],
        packageJson: pkg({
          scripts: { build: "vite build" },
          devDependencies: { "@sveltejs/kit": "^2", "@sveltejs/adapter-node": "^5" },
        }),
      },
      "pnpm",
    );
    expect(serverSk.kind).toBe("needs-server");
  });

  it("classifies plain HTML at root and in subfolder", () => {
    const rootHtml = classifyApp({ root: ["index.html", "style.css"] }, "none");
    expect(rootHtml.kind).toBe("static-html");
    expect(rootHtml.webDir).toBe("www");
    expect(rootHtml.buildCommand).toBe("node scripts/storeduo-copy-web.mjs");

    const publicHtml = classifyApp({ root: ["public/"], tree: ["public/index.html"] }, "none");
    expect(publicHtml.kind).toBe("static-html");
    expect(publicHtml.webDir).toBe("public");
  });

  it("classifies Hugo as custom-web and Django/Rails as needs-server", () => {
    const hugo = classifyApp({ root: ["hugo.toml", "content/"] }, "none");
    expect(hugo.kind).toBe("custom-web");
    expect(hugo.framework).toBe("hugo");
    expect(hugo.webDir).toBe("public");

    const django = classifyApp(
      { root: ["manage.py", "requirements.txt"], nonJsManifests: { "requirements.txt": "Django==5.1\n" } },
      "none",
    );
    expect(django.kind).toBe("needs-server");
  });
});
