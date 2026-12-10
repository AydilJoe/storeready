// `storeduo check [--dir <path>] [--json]`

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { detect, hasBlockers } from "../lib/detect.js";
import { readLocalSnapshot } from "./snapshot.js";

export interface CheckArgs {
  dir: string;
  json: boolean;
}

export function runCheck(args: CheckArgs): number {
  const target = resolve(args.dir);
  if (!existsSync(target)) {
    const msg = `Directory not found: ${target}`;
    if (args.json) {
      console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    } else {
      console.error(`Error: ${msg}`);
    }
    return 1;
  }

  const local = readLocalSnapshot(target);
  const detection = detect(local.snapshot);
  const blocked = hasBlockers(detection);

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: !blocked,
          appDir: local.appDir,
          gitRoot: local.gitRoot,
          subdir: local.subdir ?? null,
          ...detection,
        },
        null,
        2,
      ),
    );
    return blocked ? 1 : 0;
  }

  console.log(`storeduo check: ${local.appDir}`);
  if (local.subdir) console.log(`  Monorepo subdir: ${local.subdir} (git root: ${local.gitRoot})`);
  console.log(`  Kind:            ${detection.kind}`);
  console.log(`  Framework:       ${detection.framework}`);
  if (detection.kind === "flutter") {
    if (detection.flutterVersion) console.log(`  Flutter SDK:     ${detection.flutterVersion}`);
    if (detection.appName) console.log(`  App name:        ${detection.appName}`);
    if (detection.androidAppId) console.log(`  Android ID:      ${detection.androidAppId}`);
    if (detection.iosBundleId) console.log(`  iOS bundle ID:   ${detection.iosBundleId}`);
    if (detection.version) console.log(`  Version:         ${detection.version}`);
  } else {
    console.log(`  Package manager: ${detection.packageManager}`);
    if (detection.appId) console.log(`  App ID:          ${detection.appId}`);
    if (detection.webDir ?? detection.detectedWebDir) {
      console.log(`  Web dir:         ${detection.webDir ?? detection.detectedWebDir}`);
    }
    console.log(`  Build command:   ${detection.suggested.buildCommand}`);
  }
  if (detection.pwa) {
    const pwaParts = [detection.pwa.manifestPath];
    if (detection.pwa.suggestedAppName) pwaParts.push(`name="${detection.pwa.suggestedAppName}"`);
    if (detection.pwa.backgroundColor) pwaParts.push(`bg=${detection.pwa.backgroundColor}`);
    if (detection.pwa.themeColor) pwaParts.push(`theme=${detection.pwa.themeColor}`);
    console.log(`  PWA manifest:    ${pwaParts.join(" · ")}`);
  }
  console.log("");

  for (const f of detection.findings) {
    const icon = f.level === "blocker" ? "[BLOCKER]" : f.level === "warning" ? "[WARN]   " : "[OK]     ";
    console.log(`${icon} ${f.title}`);
    if (f.detail) console.log(`          ${f.detail}`);
  }

  if (detection.reviewFindings.length > 0) {
    console.log("\nStore review checklist (warnings only):");
    for (const r of detection.reviewFindings) {
      const rule = r.guideline ? ` (${r.guideline})` : "";
      console.log(`  [REVIEW] ${r.title}${rule}`);
      console.log(`           ${r.detail}`);
    }
  }

  return blocked ? 1 : 0;
}
