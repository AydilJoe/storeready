// Pure PWA manifest parsing & inspection helpers (no I/O).
// Used by detect() and review() so any existing PWA can auto-fill app name,
// splash/icon colors, and catch PWA-in-Capacitor quirks.

export interface PwaManifestIcon {
  src: string;
  sizes?: string;
  type?: string;
  purpose?: string;
  sizePx?: number;
}

export interface PwaInfo {
  manifestPath: string;
  name?: string;
  shortName?: string;
  suggestedAppName?: string;
  themeColor?: string;
  backgroundColor?: string;
  display?: string;
  startUrl?: string;
  largestIcon?: PwaManifestIcon;
  hasServiceWorker: boolean;
}

const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const HEX3_RE = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;

/** Normalizes #rgb or #rrggbb to lowercase #rrggbb; returns undefined for anything else. */
export function normalizeHexColor(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (HEX6_RE.test(trimmed)) return trimmed.toLowerCase();
  const m = trimmed.match(HEX3_RE);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase();
  return undefined;
}

function parseMaxSizePx(sizes: unknown): number | undefined {
  if (typeof sizes !== "string") return undefined;
  let best = 0;
  for (const part of sizes.split(/\s+/)) {
    const m = part.match(/^(\d+)x(\d+)$/i);
    if (m) {
      const w = Number.parseInt(m[1], 10);
      const h = Number.parseInt(m[2], 10);
      if (w === h && w > best) best = w;
    }
  }
  return best > 0 ? best : undefined;
}

function pickSuggestedAppName(shortName?: string, name?: string): string | undefined {
  for (const candidate of [shortName, name]) {
    if (!candidate) continue;
    const clean = candidate.trim().replace(/[\u0000-\u001f\u007f]/g, "");
    if (clean.length >= 1 && clean.length <= 30) return clean;
  }
  return undefined;
}

export function detectServiceWorker(tree: string[], packageJson?: string): boolean {
  if (tree.some((p) => /(^|\/)(sw|service-worker|serviceworker)\.(js|mjs|ts)$/i.test(p))) {
    return true;
  }
  if (packageJson) {
    try {
      const pkg = JSON.parse(packageJson) as Record<string, unknown>;
      const all = {
        ...((pkg.dependencies ?? {}) as Record<string, unknown>),
        ...((pkg.devDependencies ?? {}) as Record<string, unknown>),
      };
      const names = Object.keys(all);
      if (
        names.some(
          (n) =>
            n === "vite-plugin-pwa" ||
            n === "next-pwa" ||
            n === "@ducanh2912/next-pwa" ||
            n === "@serwist/next" ||
            n === "@angular/service-worker" ||
            n.startsWith("workbox-"),
        )
      ) {
        return true;
      }
    } catch {
      // ignore invalid package.json
    }
  }
  return false;
}

export function parseWebManifest(
  file: { path: string; text: string },
  hasServiceWorker: boolean,
): PwaInfo | null {
  let raw: Record<string, unknown>;
  try {
    const parsed = JSON.parse(file.text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    raw = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  const name = str(raw.name);
  const shortName = str(raw.short_name);
  const themeColor = normalizeHexColor(raw.theme_color);
  const backgroundColor = normalizeHexColor(raw.background_color);
  const display = str(raw.display);
  const startUrl = str(raw.start_url);

  let largestIcon: PwaManifestIcon | undefined;
  if (Array.isArray(raw.icons)) {
    for (const item of raw.icons) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const src = str(obj.src);
      if (!src) continue;
      const sizes = str(obj.sizes);
      const type = str(obj.type);
      const purpose = str(obj.purpose);
      const sizePx = parseMaxSizePx(sizes);
      const isPng = type === "image/png" || /\.png(\?|$)/i.test(src);

      if (!largestIcon) {
        largestIcon = { src, sizes, type, purpose, sizePx };
        continue;
      }
      const curScore = (largestIcon.sizePx ?? 0) + (largestIcon.type === "image/png" || /\.png(\?|$)/i.test(largestIcon.src) ? 10 : 0);
      const nextScore = (sizePx ?? 0) + (isPng ? 10 : 0);
      if (nextScore > curScore) {
        largestIcon = { src, sizes, type, purpose, sizePx };
      }
    }
  }

  return {
    manifestPath: file.path,
    name,
    shortName,
    suggestedAppName: pickSuggestedAppName(shortName, name),
    themeColor,
    backgroundColor,
    display,
    startUrl,
    largestIcon,
    hasServiceWorker,
  };
}
