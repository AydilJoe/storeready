// `storeduo verify-icon <path> [--ios] [--json]`

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateIconPng } from "../lib/png.js";

export interface VerifyIconArgs {
  path: string;
  ios: boolean;
  json: boolean;
}

export function runVerifyIcon(args: VerifyIconArgs): number {
  const abs = resolve(args.path);
  if (!existsSync(abs)) {
    const msg = `File not found: ${abs}`;
    if (args.json) {
      console.log(JSON.stringify({ ok: false, path: abs, errors: [msg], warnings: [] }, null, 2));
    } else {
      console.error(`Error: ${msg}`);
    }
    return 1;
  }

  const bytes = new Uint8Array(readFileSync(abs));
  const result = validateIconPng(bytes, { ios: args.ios });

  if (args.json) {
    console.log(JSON.stringify({ path: abs, ...result }, null, 2));
    return result.ok ? 0 : 1;
  }

  if (result.info) {
    console.log(
      `Icon: ${abs} (${result.info.width}x${result.info.height}, colorType=${result.info.colorType}, alpha=${result.info.hasAlpha})`,
    );
  }
  for (const e of result.errors) console.error(`[ERROR] ${e}`);
  for (const w of result.warnings) console.warn(`[WARN]  ${w}`);
  if (result.ok && result.warnings.length === 0) {
    console.log("[OK] Valid 1024x1024 PNG icon.");
  }
  return result.ok ? 0 : 1;
}
