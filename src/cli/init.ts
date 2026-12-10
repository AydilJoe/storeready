// `storeduo init [options]`

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  addCapacitorPackages,
  addStaticExport,
  appendGitignore,
  chooseAssetDir,
  COPY_WEB_SCRIPT,
  COPY_WEB_SCRIPT_PATH,
  createStaticPackageJson,
  generateCapacitorConfig,
  validateCapacitorChoices,
} from "../lib/capacitorize.js";
import { detect } from "../lib/detect.js";
import {
  generateFlutterLauncherIconsConfig,
  patchAndroidGradleSigning,
} from "../lib/flutter.js";
import {
  buildCommandFor,
  generateFiles,
  validateOptions,
  type EasyModeAssets,
  type PackageManager,
  type ReleaseTrigger,
  type SetupOptions,
} from "../lib/generate.js";
import { defaultAppName } from "../lib/input.js";
import { validateIconPng } from "../lib/png.js";
import { readLocalSnapshot } from "./snapshot.js";

export interface InitArgs {
  dir: string;
  appId?: string;
  appName?: string;
  webDir?: string;
  buildCmd?: string;
  platforms?: string;
  pm?: string;
  flutterVersion?: string;
  trigger?: string;
  branch?: string;
  icon?: string;
  iconBg?: string;
  splashBg?: string;
  splashDark?: string;
  playLang?: string;
  ci?: boolean;
  dryRun: boolean;
  force: boolean;
  json: boolean;
}

interface PlannedWrite {
  absPath: string;
  displayPath: string;
  content?: string;
  binary?: Uint8Array;
  overwriteExisting: boolean;
}

function fail(json: boolean, errors: string[]): number {
  if (json) {
    console.log(JSON.stringify({ ok: false, errors }, null, 2));
  } else {
    for (const e of errors) console.error(`Error: ${e}`);
  }
  return 1;
}

function parsePlatformsArg(raw: string | undefined): { android: boolean; ios: boolean } | null {
  if (!raw) return { android: true, ios: true };
  const parts = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const valid = parts.every((p) => p === "android" || p === "ios");
  if (!valid || parts.length === 0) return null;
  return { android: parts.includes("android"), ios: parts.includes("ios") };
}

export function runInit(args: InitArgs): number {
  const target = resolve(args.dir);
  if (!existsSync(target)) {
    return fail(args.json, [`Directory not found: ${target}`]);
  }

  const platforms = parsePlatformsArg(args.platforms);
  if (!platforms) {
    return fail(args.json, ['--platforms must be a comma-separated list of "android" and/or "ios".']);
  }

  const local = readLocalSnapshot(target);
  const detection = detect(local.snapshot);
  const isFlutter = detection.kind === "flutter";

  if (detection.kind === "needs-server" && !(args.buildCmd && args.webDir)) {
    return fail(args.json, [
      `This app needs its own server: ${detection.serverBlockers.join("; ")}.`,
      "Move server/API logic to a hosted backend and make the frontend static, or pass --build-cmd and --web-dir if you already have a static build.",
    ]);
  }

  const warnings: string[] = [];
  const planned: PlannedWrite[] = [];

  const needsCapacitor = !isFlutter && detection.kind !== "capacitor";
  const effectivePm: PackageManager = isFlutter
    ? "none"
    : (args.pm as PackageManager | undefined) ??
      (detection.packageManager === "none" ? "npm" : detection.packageManager);

  const webDir = args.webDir ?? detection.webDir ?? detection.detectedWebDir;
  const buildCommand = isFlutter
    ? "flutter build"
    : args.buildCmd ??
      detection.detectedBuildCommand ??
      (detection.hasBuildScript ? buildCommandFor(effectivePm) : detection.suggested.buildCommand);

  // 1. Capacitor scaffolding if not already a full Capacitor repo
  if (needsCapacitor) {
    const appId = args.appId ?? detection.appId ?? "";
    const appName = args.appName ?? detection.appName ?? defaultAppName(basename(local.appDir));
    const capErrors = validateCapacitorChoices({
      appId,
      appName,
      webDir: webDir ?? "",
      iconBackground: args.iconBg,
      splashBackground: args.splashBg,
      splashBackgroundDark: args.splashDark,
    });
    if (capErrors.length > 0) {
      return fail(args.json, capErrors);
    }

    if (detection.kind !== "capacitor-config-only") {
      const capCfg = generateCapacitorConfig({ appId, appName, webDir: webDir! });
      planned.push({
        absPath: join(local.appDir, capCfg.path),
        displayPath: local.subdir ? `${local.subdir}/${capCfg.path}` : capCfg.path,
        content: capCfg.content,
        overwriteExisting: args.force,
      });
    }

    // package.json edit or creation
    const pkgPath = join(local.appDir, "package.json");
    if (local.snapshot.packageJson) {
      const updatedPkg = addCapacitorPackages(local.snapshot.packageJson, platforms);
      if (updatedPkg !== local.snapshot.packageJson) {
        planned.push({
          absPath: pkgPath,
          displayPath: local.subdir ? `${local.subdir}/package.json` : "package.json",
          content: updatedPkg,
          overwriteExisting: true,
        });
      }
    } else {
      const createdPkg = createStaticPackageJson(basename(local.appDir), buildCommand, platforms);
      planned.push({
        absPath: pkgPath,
        displayPath: local.subdir ? `${local.subdir}/package.json` : "package.json",
        content: createdPkg,
        overwriteExisting: args.force,
      });
    }

    // Root static HTML copy script + .gitignore
    if (detection.kind === "static-html" && local.snapshot.root.includes("index.html") && webDir === "www") {
      planned.push({
        absPath: join(local.appDir, COPY_WEB_SCRIPT_PATH),
        displayPath: local.subdir ? `${local.subdir}/${COPY_WEB_SCRIPT_PATH}` : COPY_WEB_SCRIPT_PATH,
        content: COPY_WEB_SCRIPT,
        overwriteExisting: args.force,
      });
      const giPath = join(local.appDir, ".gitignore");
      const existingGi = existsSync(giPath) ? readFileSync(giPath, "utf8") : undefined;
      const updatedGi = appendGitignore(existingGi, "www/");
      if (updatedGi !== existingGi) {
        planned.push({
          absPath: giPath,
          displayPath: local.subdir ? `${local.subdir}/.gitignore` : ".gitignore",
          content: updatedGi,
          overwriteExisting: true,
        });
      }
    }

    // Next.js static export config edit
    if (detection.framework === "next" && !detection.nextStaticExport && local.snapshot.nextConfig) {
      const edit = addStaticExport(local.snapshot.nextConfig.name, local.snapshot.nextConfig.text);
      if (edit.edited && edit.content) {
        planned.push({
          absPath: join(local.appDir, local.snapshot.nextConfig.name),
          displayPath: local.subdir
            ? `${local.subdir}/${local.snapshot.nextConfig.name}`
            : local.snapshot.nextConfig.name,
          content: edit.content,
          overwriteExisting: true,
        });
      } else if (edit.reason && edit.reason !== "already-enabled") {
        warnings.push(edit.reason);
      }
    }
  }

  // 1b. Flutter Android Gradle release signing patch (safe auto-patch for standard templates)
  if (isFlutter && platforms.android && local.snapshot.androidBuildGradle && !detection.androidGradleSigningConfigured) {
    const patch = patchAndroidGradleSigning(
      local.snapshot.androidBuildGradle.name,
      local.snapshot.androidBuildGradle.text,
    );
    if (patch.edited && patch.content) {
      planned.push({
        absPath: join(local.appDir, local.snapshot.androidBuildGradle.name),
        displayPath: local.subdir
          ? `${local.subdir}/${local.snapshot.androidBuildGradle.name}`
          : local.snapshot.androidBuildGradle.name,
        content: patch.content,
        overwriteExisting: true,
      });
      const giPath = join(local.appDir, ".gitignore");
      const existingGi = existsSync(giPath) ? readFileSync(giPath, "utf8") : undefined;
      const updatedGi = appendGitignore(existingGi, "android/key.properties");
      if (updatedGi !== existingGi) {
        planned.push({
          absPath: giPath,
          displayPath: local.subdir ? `${local.subdir}/.gitignore` : ".gitignore",
          content: updatedGi,
          overwriteExisting: true,
        });
      }
    } else if (patch.reason && patch.reason !== "already-configured") {
      warnings.push(patch.reason);
    }
  }

  // 2. Optional icon copy + Easy Mode assets config (Capacitor) or flutter_launcher_icons.yaml (Flutter)
  let assetsConfig: EasyModeAssets | undefined;
  let flutterIconConfigured = false;
  if (args.icon) {
    const iconAbs = resolve(args.icon);
    if (!existsSync(iconAbs)) {
      return fail(args.json, [`Icon file not found: ${iconAbs}`]);
    }
    const bytes = new Uint8Array(readFileSync(iconAbs));
    const iconCheck = validateIconPng(bytes, { ios: platforms.ios });
    if (!iconCheck.ok) {
      return fail(args.json, iconCheck.errors);
    }
    warnings.push(...iconCheck.warnings);

    const assetDir = chooseAssetDir(local.snapshot.root, local.snapshot.assetFiles);
    if (isFlutter) {
      const destRel = `${assetDir}/icon.png`;
      planned.push({
        absPath: join(local.appDir, destRel),
        displayPath: local.subdir ? `${local.subdir}/${destRel}` : destRel,
        binary: bytes,
        overwriteExisting: args.force,
      });
      const iconBg = args.iconBg ?? "#ffffff";
      planned.push({
        absPath: join(local.appDir, "flutter_launcher_icons.yaml"),
        displayPath: local.subdir ? `${local.subdir}/flutter_launcher_icons.yaml` : "flutter_launcher_icons.yaml",
        content: generateFlutterLauncherIconsConfig(destRel, iconBg),
        overwriteExisting: args.force,
      });
      flutterIconConfigured = true;
    } else {
      const destRel = `${assetDir}/logo.png`;
      planned.push({
        absPath: join(local.appDir, destRel),
        displayPath: local.subdir ? `${local.subdir}/${destRel}` : destRel,
        binary: bytes,
        overwriteExisting: args.force,
      });
      const defaultLightBg = detection.pwa?.backgroundColor ?? detection.pwa?.themeColor ?? "#ffffff";
      assetsConfig = {
        assetPath: assetDir,
        iconBackground: args.iconBg ?? defaultLightBg,
        splashBackground: args.splashBg ?? defaultLightBg,
        splashBackgroundDark: args.splashDark ?? "#111111",
      };
    }
  }

  // 3. Release workflow, optional CI workflow, Fastfile, and Play changelog
  const trigger = (args.trigger ?? "tag") as ReleaseTrigger;
  const flutterVersion = args.flutterVersion ?? detection.flutterVersion;
  const setupOptions: SetupOptions = {
    ...(isFlutter ? { runtime: "flutter" as const } : {}),
    ...(isFlutter && flutterVersion ? { flutterVersion } : {}),
    android: platforms.android,
    ios: platforms.ios,
    buildCommand,
    packageManager: effectivePm,
    nodeVersion: detection.suggested.nodeVersion,
    androidCommitted: detection.suggested.androidCommitted,
    iosCommitted: detection.suggested.iosCommitted,
    playLanguage: args.playLang ?? "en-US",
    trigger,
    releaseBranch: args.branch ?? "main",
    ...(local.subdir ? { subdir: local.subdir } : {}),
    ...(assetsConfig ? { assets: assetsConfig } : {}),
    ...(args.ci ? { ci: true } : {}),
  };

  const optErrors = validateOptions(setupOptions);
  if (optErrors.length > 0) {
    return fail(args.json, optErrors);
  }

  const generated = generateFiles(setupOptions);
  for (const f of generated) {
    const absPath = join(local.gitRoot, f.path);
    planned.push({
      absPath,
      displayPath: f.path,
      content: f.content,
      overwriteExisting: args.force,
    });
  }

  // 4. Write or dry-run
  const written: string[] = [];
  const skipped: string[] = [];

  for (const item of planned) {
    const exists = existsSync(item.absPath);
    if (exists && !item.overwriteExisting) {
      skipped.push(item.displayPath);
      continue;
    }
    if (!args.dryRun) {
      mkdirSync(dirname(item.absPath), { recursive: true });
      if (item.binary) {
        writeFileSync(item.absPath, item.binary);
      } else {
        writeFileSync(item.absPath, item.content!, "utf8");
      }
    }
    written.push(item.displayPath);
  }

  const installCmd =
    effectivePm === "pnpm"
      ? "pnpm install"
      : effectivePm === "yarn" || effectivePm === "yarn-berry"
        ? "yarn install"
        : effectivePm === "bun"
          ? "bun install"
          : "npm install";

  const versionSource = isFlutter ? "pubspec.yaml" : "package.json";
  const nextSteps = isFlutter
    ? [
        "Run `flutter pub get` and verify `flutter analyze` / `flutter test` pass.",
        ...(flutterIconConfigured
          ? ["Add `flutter_launcher_icons` to dev_dependencies and run `dart run flutter_launcher_icons` to generate native icons."]
          : []),
        "Run `storeduo secrets --check` and configure missing GitHub Secrets (or test iOS free first with `ios_lane: build-only` for AltStore).",
        trigger === "branch"
          ? `Push to \`${setupOptions.releaseBranch}\` (or run Actions -> Store release) to build and upload.`
          : trigger === "cadence"
            ? `Bump ${versionSource} minor version on \`${setupOptions.releaseBranch}\` for immediate release, let patch bumps ship on the weekly schedule, or push a \`v*\` tag.`
            : "Push a version tag (e.g. `git tag v1.0.0 && git push origin v1.0.0`) or run Actions -> Store release.",
      ]
    : [
        ...(needsCapacitor ? [`Run \`${installCmd}\` to install Capacitor and update the lockfile.`] : []),
        `Run \`${buildCommand}\` and confirm index.html exists in \`${webDir ?? "your webDir"}\`.`,
        "Run `storeduo secrets --check` and configure missing GitHub Secrets (or test iOS free first with `ios_lane: build-only` for AltStore).",
        trigger === "branch"
          ? `Push to \`${setupOptions.releaseBranch}\` (or run Actions -> Store release) to build and upload.`
          : trigger === "cadence"
            ? `Bump ${versionSource} minor version on \`${setupOptions.releaseBranch}\` for immediate release, let patch bumps ship on the weekly schedule, or push a \`v*\` tag.`
            : "Push a version tag (e.g. `git tag v1.0.0 && git push origin v1.0.0`) or run Actions -> Store release.",
      ];

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: args.dryRun,
          written,
          skipped,
          warnings,
          nextSteps,
        },
        null,
        2,
      ),
    );
    return 0;
  }

  console.log(args.dryRun ? "Dry run (no files written):" : "storeduo init complete:");
  for (const p of written) console.log(`  [WRITE] ${p}`);
  for (const p of skipped) console.log(`  [SKIP]  ${p} (already exists; pass --force to overwrite)`);
  for (const w of warnings) console.warn(`  [WARN]  ${w}`);
  console.log("\nNext steps:");
  for (const step of nextSteps) console.log(`  - ${step}`);
  return 0;
}
