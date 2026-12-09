import { describe, expect, it } from "vitest";
import { detect } from "../src/lib/detect.js";
import { detectServiceWorker, normalizeHexColor, parseWebManifest } from "../src/lib/pwa.js";

describe("PWA manifest parsing", () => {
  it("normalizes 3-digit and 6-digit hex colors and ignores invalid values", () => {
    expect(normalizeHexColor("#FFF")).toBe("#ffffff");
    expect(normalizeHexColor(" #0f172a ")).toBe("#0f172a");
    expect(normalizeHexColor("rgb(0,0,0)")).toBeUndefined();
    expect(normalizeHexColor("white")).toBeUndefined();
  });

  it("extracts short_name, colors, display, and largest PNG icon from manifest.webmanifest", () => {
    const pwa = parseWebManifest(
      {
        path: "public/manifest.webmanifest",
        text: JSON.stringify({
          name: "My Awesome Progressive Web Application With A Very Long Name",
          short_name: "MyPWA",
          theme_color: "#0ea5e9",
          background_color: "#fff",
          display: "standalone",
          start_url: "/",
          icons: [
            { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
            { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
          ],
        }),
      },
      true,
    );

    expect(pwa).toEqual({
      manifestPath: "public/manifest.webmanifest",
      name: "My Awesome Progressive Web Application With A Very Long Name",
      shortName: "MyPWA",
      suggestedAppName: "MyPWA",
      themeColor: "#0ea5e9",
      backgroundColor: "#ffffff",
      display: "standalone",
      startUrl: "/",
      largestIcon: {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
        sizePx: 512,
      },
      hasServiceWorker: true,
    });
  });

  it("detects service workers from files or vite-plugin-pwa dependency", () => {
    expect(detectServiceWorker(["public/sw.js"])).toBe(true);
    expect(detectServiceWorker(["src/service-worker.ts"])).toBe(true);
    expect(
      detectServiceWorker(["src/App.tsx"], JSON.stringify({ devDependencies: { "vite-plugin-pwa": "^0.20.0" } })),
    ).toBe(true);
    expect(detectServiceWorker(["src/App.tsx"], JSON.stringify({ dependencies: { react: "^19" } }))).toBe(false);
  });

  it("wires PWA manifest detection and PWA review warnings into detect()", () => {
    const res = detect({
      root: ["package.json", "vite.config.ts", "index.html", "public/"],
      tree: ["package.json", "vite.config.ts", "index.html", "public/manifest.webmanifest", "public/sw.js"],
      packageJson: JSON.stringify({
        name: "demo-pwa",
        version: "1.0.0",
        scripts: { build: "vite build" },
        dependencies: { react: "^19" },
        devDependencies: { vite: "^6" },
      }),
      webManifest: {
        path: "public/manifest.webmanifest",
        text: JSON.stringify({
          short_name: "DemoPWA",
          background_color: "#112233",
          theme_color: "#445566",
        }),
      },
      indexHtml: '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head></html>',
    });

    expect(res.appName).toBe("DemoPWA");
    expect(res.pwa?.backgroundColor).toBe("#112233");
    expect(res.findings.some((f) => f.title.includes("PWA manifest found"))).toBe(true);
    expect(res.reviewFindings.map((r) => r.id)).toContain("pwa-service-worker");
    expect(res.reviewFindings.map((r) => r.id)).toContain("pwa-safe-area");
    expect(res.reviewFindings.map((r) => r.id)).not.toContain("offline");
  });
});
