import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { runCheck } from "../src/cli/check.js";
import { runInit } from "../src/cli/init.js";
import { detect, hasBlockers } from "../src/lib/detect.js";
import {
  extractAndroidAppId,
  extractFlutterAppName,
  extractFvmFlutterVersion,
  extractIosBundleId,
  generateFlutterLauncherIconsConfig,
  hasGradleKeyPropertiesSigning,
  isValidFlutterVersion,
  parsePubspec,
  patchAndroidGradleSigning,
} from "../src/lib/flutter.js";
import {
  CI_WORKFLOW_PATH,
  defaultOptions,
  FASTFILE_PATH,
  FLUTTER_FASTFILE,
  generateFiles,
  validateOptions,
  WORKFLOW_PATH,
} from "../src/lib/generate.js";
import { checkStoreReview } from "../src/lib/review.js";

const SAMPLE_PUBSPEC = `name: chairside_app
description: Offline dental locum app
publish_to: 'none'
version: 1.2.0+5

environment:
  sdk: ^3.7.0

dependencies:
  flutter:
    sdk: flutter
  camera: ^0.11.0
  local_auth: ^2.3.0
  firebase_auth: ^5.3.0
  flutter_stripe: ^11.0.0

dev_dependencies:
  flutter_test:
    sdk: flutter
`;

const SAMPLE_GRADLE_KTS = `plugins {
    id("com.android.application")
    id("kotlin-android")
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "com.chairside.dental"
    compileSdk = flutter.compileSdkVersion

    defaultConfig {
        applicationId = "com.chairside.dental"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}
`;

const SAMPLE_GRADLE_GROOVY = `android {
    namespace "com.chairside.dental"
    defaultConfig {
        applicationId "com.chairside.dental"
        minSdkVersion 24
    }
    buildTypes {
        release {
            signingConfig signingConfigs.debug
        }
    }
}
`;

const SAMPLE_PBXPROJ = `
/* Begin XCBuildConfiguration section */
    PRODUCT_BUNDLE_IDENTIFIER = com.chairside.dental;
    PRODUCT_BUNDLE_IDENTIFIER = com.chairside.dental.RunnerTests;
/* End XCBuildConfiguration section */
`;

const SAMPLE_INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key>
  <string>Chairside</string>
  <key>NSCameraUsageDescription</key>
  <string>Clinical photography</string>
</dict>
</plist>
`;

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("flutter helpers", () => {
  it("parses pubspec.yaml name, version, flutter sdk, and dependencies", () => {
    const parsed = parsePubspec(SAMPLE_PUBSPEC);
    expect(parsed).not.toBeNull();
    expect(parsed!.isFlutter).toBe(true);
    expect(parsed!.name).toBe("chairside_app");
    expect(parsed!.version).toBe("1.2.0+5");
    expect(parsed!.versionName).toBe("1.2.0");
    expect(parsed!.dependencies).toContain("camera");
    expect(parsed!.dependencies).toContain("firebase_auth");
    expect(parsed!.devDependencies).toContain("flutter_test");
  });

  it("distinguishes non-Flutter Dart packages", () => {
    const parsed = parsePubspec("name: cli_tool\nversion: 1.0.0\ndependencies:\n  args: ^2.0.0\n");
    expect(parsed?.isFlutter).toBe(false);
  });

  it("validates Flutter version strings", () => {
    expect(isValidFlutterVersion("1.0.0")).toBe(true);
    expect(isValidFlutterVersion("1.2.3+42")).toBe(true);
    expect(isValidFlutterVersion("1.2.3-beta.1")).toBe(false);
    expect(isValidFlutterVersion("1.2")).toBe(false);
  });

  it("extracts Android applicationId, iOS bundle ID, app name, and .fvmrc version", () => {
    expect(extractAndroidAppId(SAMPLE_GRADLE_KTS)).toBe("com.chairside.dental");
    expect(extractAndroidAppId(SAMPLE_GRADLE_GROOVY)).toBe("com.chairside.dental");
    expect(extractIosBundleId(SAMPLE_PBXPROJ)).toBe("com.chairside.dental");
    expect(
      extractIosBundleId(
        "PRODUCT_BUNDLE_IDENTIFIER = com.chairside.dental.Widget;\nPRODUCT_BUNDLE_IDENTIFIER = com.chairside.dental;",
      ),
    ).toBe("com.chairside.dental");
    expect(extractFlutterAppName({ infoPlist: SAMPLE_INFO_PLIST, pubspecName: "chairside_app" })).toBe("Chairside");
    expect(extractFlutterAppName({ pubspecName: "chairside_app" })).toBe("Chairside App");
    expect(extractFvmFlutterVersion('{"flutter": "3.29.0"}')).toBe("3.29.0");
  });

  it("safely patches standard Kotlin DSL and Groovy build.gradle files for key.properties", () => {
    expect(hasGradleKeyPropertiesSigning(SAMPLE_GRADLE_KTS)).toBe(false);
    const kts = patchAndroidGradleSigning("android/app/build.gradle.kts", SAMPLE_GRADLE_KTS);
    expect(kts.edited).toBe(true);
    expect(kts.content).toContain('rootProject.file("key.properties")');
    expect(kts.content).toContain('create("release")');
    expect(hasGradleKeyPropertiesSigning(kts.content)).toBe(true);
    // Idempotent second call
    expect(patchAndroidGradleSigning("android/app/build.gradle.kts", kts.content!).edited).toBe(false);

    const groovy = patchAndroidGradleSigning("android/app/build.gradle", SAMPLE_GRADLE_GROOVY);
    expect(groovy.edited).toBe(true);
    expect(groovy.content).toContain('rootProject.file("key.properties")');
    expect(hasGradleKeyPropertiesSigning(groovy.content)).toBe(true);
  });

  it("generates flutter_launcher_icons.yaml", () => {
    const cfg = generateFlutterLauncherIconsConfig("assets/icon.png", "#f2ebd9");
    const parsed = parseYaml(cfg) as { flutter_launcher_icons: Record<string, unknown> };
    expect(parsed.flutter_launcher_icons.image_path).toBe("assets/icon.png");
    expect(parsed.flutter_launcher_icons.adaptive_icon_background).toBe("#f2ebd9");
    expect(parsed.flutter_launcher_icons.remove_alpha_ios).toBe(true);
  });
});

describe("Flutter detection & store review", () => {
  it("classifies and audits a Flutter repo without web-only warnings", () => {
    const d = detect({
      root: ["pubspec.yaml", "lib/", "android/", "ios/"],
      tree: ["pubspec.yaml", "lib/main.dart"],
      pubspecYaml: SAMPLE_PUBSPEC,
      androidBuildGradle: { name: "android/app/build.gradle.kts", text: SAMPLE_GRADLE_KTS },
      iosPbxproj: SAMPLE_PBXPROJ,
      iosInfoPlist: SAMPLE_INFO_PLIST,
      fvmrc: '{"flutter": "3.29.0"}',
    });

    expect(d.kind).toBe("flutter");
    expect(d.framework).toBe("flutter");
    expect(d.appId).toBe("com.chairside.dental");
    expect(d.appName).toBe("Chairside");
    expect(d.version).toBe("1.2.0");
    expect(d.flutterVersion).toBe("3.29.0");
    expect(d.androidGradleSigningConfigured).toBe(false);
    expect(d.suggested.runtime).toBe("flutter");
    expect(hasBlockers(d)).toBe(false);

    const reviewIds = d.reviewFindings.map((r) => r.id);
    expect(reviewIds).not.toContain("website-only");
    expect(reviewIds).not.toContain("pwa-service-worker");
    expect(reviewIds).not.toContain("pwa-safe-area");
    expect(reviewIds).toContain("account-deletion");
    expect(reviewIds).toContain("payments");
    expect(reviewIds).toContain("ios-usage-descriptions");
    const usage = d.reviewFindings.find((r) => r.id === "ios-usage-descriptions")!;
    // NSCameraUsageDescription is present, NSFaceIDUsageDescription is missing
    expect(usage.detail).toContain("NSFaceIDUsageDescription");
    expect(usage.detail).not.toContain("NSCameraUsageDescription");
  });

  it("blocks invalid pubspec versions and warns on mismatched IDs", () => {
    const d = detect({
      root: ["pubspec.yaml", "android/", "ios/"],
      pubspecYaml: "name: bad\nversion: 1.0.0-beta.1\ndependencies:\n  flutter:\n    sdk: flutter\n",
      androidBuildGradle: { name: "android/app/build.gradle.kts", text: 'applicationId = "com.a.one"' },
      iosPbxproj: "PRODUCT_BUNDLE_IDENTIFIER = com.a.two;",
    });
    expect(hasBlockers(d)).toBe(true);
    expect(d.findings.some((f) => f.level === "warning" && f.title.includes("differs from iOS bundle ID"))).toBe(true);
  });

  it("passes checkStoreReview cleanly when Info.plist covers all plugins", () => {
    const findings = checkStoreReview({
      kind: "flutter",
      pubspecYaml: "name: clean\nversion: 1.0.0\ndependencies:\n  flutter:\n    sdk: flutter\n  camera: ^0.11.0\n",
      iosInfoPlist: "<dict><key>NSCameraUsageDescription</key><string>OK</string></dict>",
      tree: ["lib/privacy_screen.dart"],
    });
    expect(findings).toEqual([]);
  });
});

describe("Flutter workflow & Fastfile generation", () => {
  it("emits valid YAML for tag, cadence, branch, monorepo, and CI variants", () => {
    const variants = [
      { ...defaultOptions(), runtime: "flutter" as const },
      { ...defaultOptions(), runtime: "flutter" as const, trigger: "cadence" as const, ci: true },
      { ...defaultOptions(), runtime: "flutter" as const, trigger: "branch" as const, flutterVersion: "3.29.0" },
      { ...defaultOptions(), runtime: "flutter" as const, subdir: "apps/mobile", ci: true },
      { ...defaultOptions(), runtime: "flutter" as const, android: false, ci: true },
    ];

    for (const opts of variants) {
      expect(validateOptions(opts)).toEqual([]);
      const files = generateFiles(opts);
      const wf = files.find((f) => f.path === WORKFLOW_PATH)!;
      expect(wf).toBeDefined();
      const parsed = parseYaml(wf.content) as Record<string, unknown>;
      expect(parsed.name).toBe("Store release");
      expect(wf.content).toContain("subosito/flutter-action@v2");
      expect(wf.content).toContain("pubspec.yaml");

      if (opts.ci) {
        const ci = files.find((f) => f.path === CI_WORKFLOW_PATH)!;
        expect(ci).toBeDefined();
        const parsedCi = parseYaml(ci.content) as Record<string, unknown>;
        expect(parsedCi.name).toBe("Store CI");
        expect(ci.content).toContain("flutter analyze");
        expect(ci.content).toContain("flutter test");
      }

      if (opts.ios) {
        const expectedFastfile = opts.subdir ? `${opts.subdir}/${FASTFILE_PATH}` : FASTFILE_PATH;
        const ff = files.find((f) => f.path === expectedFastfile)!;
        expect(ff.content).toBe(FLUTTER_FASTFILE);
        expect(ff.content).toContain("ios/Runner.xcworkspace");
        expect(ff.content).toContain("pubspec_version");
        expect(ff.content).toContain("app_extension_targets.each");
        expect(ff.content).toContain("com.apple.product-type.app-extension");
        expect(ff.content).toContain("provisioningProfiles: profiles,");
        expect(ff.content).toContain(String.raw`/^version:\s*['"]?(\d+\.\d+\.\d+)/`);
        expect(ff.content).toContain("DEVELOPMENT_TEAM=#{team_id} CODE_SIGN_STYLE=Manual");
      }
    }
  });
});

describe("CLI check & init on a Flutter directory", () => {
  it("runs check and init end-to-end, patching build.gradle.kts and writing Flutter workflows", () => {
    const dir = mkdtempSync(join(tmpdir(), "storeduo-flutter-"));
    tempDirs.push(dir);
    mkdirSync(join(dir, ".git"), { recursive: true });
    mkdirSync(join(dir, "lib"), { recursive: true });
    mkdirSync(join(dir, "android", "app"), { recursive: true });
    mkdirSync(join(dir, "ios", "Runner.xcodeproj"), { recursive: true });
    mkdirSync(join(dir, "ios", "Runner"), { recursive: true });

    writeFileSync(join(dir, "pubspec.yaml"), SAMPLE_PUBSPEC);
    writeFileSync(join(dir, "android", "app", "build.gradle.kts"), SAMPLE_GRADLE_KTS);
    writeFileSync(join(dir, "ios", "Runner.xcodeproj", "project.pbxproj"), SAMPLE_PBXPROJ);
    writeFileSync(join(dir, "ios", "Runner", "Info.plist"), SAMPLE_INFO_PLIST);

    const checkCode = runCheck({ dir, json: true });
    expect(checkCode).toBe(0);

    const initCode = runInit({
      dir,
      trigger: "cadence",
      ci: true,
      dryRun: false,
      force: false,
      json: true,
    });
    expect(initCode).toBe(0);

    const workflowText = readFileSync(join(dir, WORKFLOW_PATH), "utf8");
    expect(workflowText).toContain("flutter build appbundle --release");
    expect(workflowText).toContain("flutter build ios --release --no-codesign");
    expect(workflowText).toContain('paths: ["pubspec.yaml"]');

    const ciText = readFileSync(join(dir, CI_WORKFLOW_PATH), "utf8");
    expect(ciText).toContain("flutter analyze");

    const fastfileText = readFileSync(join(dir, FASTFILE_PATH), "utf8");
    expect(fastfileText).toContain('scheme: "Runner"');

    const patchedGradle = readFileSync(join(dir, "android", "app", "build.gradle.kts"), "utf8");
    expect(hasGradleKeyPropertiesSigning(patchedGradle)).toBe(true);

    const gitignore = readFileSync(join(dir, ".gitignore"), "utf8");
    expect(gitignore).toContain("android/key.properties");
  });
});
