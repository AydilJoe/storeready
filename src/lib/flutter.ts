// Pure Flutter project helpers: pubspec.yaml parsing, Android/iOS ID & name
// extraction, Gradle release-signing inspection/patching, and icon config.
// Zero runtime dependencies; no I/O.

export interface PubspecInfo {
  isFlutter: boolean;
  name?: string;
  /** Raw version string from pubspec.yaml (e.g. "1.2.3+4" or "1.2.3"). */
  version?: string;
  /** Semantic version without the optional "+build" suffix (e.g. "1.2.3"). */
  versionName?: string;
  dependencies: string[];
  devDependencies: string[];
}

export interface GradleSigningPatch {
  edited: boolean;
  content?: string;
  reason?: string;
}

/**
 * Lightweight, zero-dependency parser for the subset of pubspec.yaml that
 * storeduo needs (name, version, sdk: flutter, dependency package names).
 */
export function parsePubspec(text: string | undefined): PubspecInfo | null {
  if (!text) return null;
  const lines = text.replace(/\r\n/g, "\n").split("\n");

  let name: string | undefined;
  let version: string | undefined;
  let isFlutter = false;
  const dependencies: string[] = [];
  const devDependencies: string[] = [];

  let section: "none" | "dependencies" | "dev_dependencies" | "other" = "none";
  let currentDep: string | undefined;

  for (const rawLine of lines) {
    // Strip inline comments outside quotes (good enough for pubspec keys/values)
    const line = rawLine.replace(/\s+#.*$/, "");
    if (!line.trim() || line.trim().startsWith("#")) continue;

    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();

    if (indent === 0) {
      currentDep = undefined;
      const top = trimmed.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
      if (!top) {
        section = "other";
        continue;
      }
      const [, key, val] = top;
      const cleanVal = val.trim().replace(/^['"]|['"]$/g, "");
      if (key === "name" && cleanVal) {
        name = cleanVal;
        section = "none";
      } else if (key === "version" && cleanVal) {
        version = cleanVal;
        section = "none";
      } else if (key === "dependencies") {
        section = "dependencies";
      } else if (key === "dev_dependencies") {
        section = "dev_dependencies";
      } else if (key === "flutter") {
        // Top-level `flutter:` block is also a strong indicator, though `sdk: flutter` is canonical.
        section = "other";
      } else {
        section = "other";
      }
      continue;
    }

    if (section === "dependencies" || section === "dev_dependencies") {
      if (indent === 2) {
        const m = trimmed.match(/^([A-Za-z0-9_-]+)\s*:/);
        if (m) {
          currentDep = m[1];
          if (section === "dependencies") dependencies.push(currentDep);
          else devDependencies.push(currentDep);
        }
      } else if (indent >= 4 && currentDep === "flutter" && /^sdk\s*:\s*flutter\b/.test(trimmed)) {
        isFlutter = true;
      }
    }
  }

  const versionName = version ? version.split("+")[0] : undefined;

  return {
    isFlutter,
    name,
    version,
    versionName,
    dependencies: [...new Set(dependencies)],
    devDependencies: [...new Set(devDependencies)],
  };
}

/** Validates Flutter pubspec version: X.Y.Z or X.Y.Z+build. */
export function isValidFlutterVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+(\+\d+)?$/.test(version);
}

/** Extracts `applicationId` from Android Groovy (`build.gradle`) or Kotlin DSL (`build.gradle.kts`). */
export function extractAndroidAppId(gradleText: string | undefined): string | undefined {
  if (!gradleText) return undefined;
  const m = gradleText.match(/\bapplicationId\s*(?:=|\s)\s*["']([^"']+)["']/);
  return m ? m[1].trim() : undefined;
}

/**
 * Extracts `PRODUCT_BUNDLE_IDENTIFIER` for the main iOS Runner target from
 * `ios/Runner.xcodeproj/project.pbxproj`, ignoring test targets (`RunnerTests`) and app extensions.
 */
export function extractIosBundleId(pbxprojText: string | undefined): string | undefined {
  if (!pbxprojText) return undefined;
  const matches = [...pbxprojText.matchAll(/PRODUCT_BUNDLE_IDENTIFIER\s*=\s*"?([^";\r\n]+)"?\s*;/g)];
  const candidates = matches
    .map((m) => m[1].trim())
    .filter((id) => id && !id.includes("$(") && !/\.RunnerTests$/i.test(id) && !/Tests$/i.test(id));
  // App extensions (widgets, share sheets) carry the app's ID plus a suffix,
  // so the shortest ID is the app's own, wherever Xcode listed it.
  return candidates.reduce<string | undefined>((best, id) => (!best || id.length < best.length ? id : best), undefined);
}

/** Extracts display app name from iOS Info.plist, AndroidManifest.xml, or pubspec name. */
export function extractFlutterAppName(opts: {
  infoPlist?: string;
  androidManifest?: string;
  pubspecName?: string;
}): string | undefined {
  if (opts.infoPlist) {
    for (const key of ["CFBundleDisplayName", "CFBundleName"]) {
      const m = opts.infoPlist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`));
      if (m && m[1].trim() && !m[1].includes("$(")) {
        return m[1].trim();
      }
    }
  }
  if (opts.androidManifest) {
    const m = opts.androidManifest.match(/android:label\s*=\s*"([^"]+)"/);
    if (m && m[1].trim() && !m[1].startsWith("@string/")) {
      return m[1].trim();
    }
  }
  if (opts.pubspecName) {
    return opts.pubspecName
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(" ");
  }
  return undefined;
}

/** Extracts a pinned Flutter version from `.fvmrc` JSON (e.g. `{"flutter": "3.29.0"}`). */
export function extractFvmFlutterVersion(fvmrcText: string | undefined): string | undefined {
  if (!fvmrcText) return undefined;
  try {
    const parsed = JSON.parse(fvmrcText) as Record<string, unknown>;
    const v = parsed.flutter ?? parsed.flutterSdkVersion;
    return typeof v === "string" && v.trim() ? v.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** True when `android/app/build.gradle(.kts)` already loads `key.properties` for release signing. */
export function hasGradleKeyPropertiesSigning(gradleText: string | undefined): boolean {
  if (!gradleText) return false;
  return /key\.properties/.test(gradleText) && /signingConfigs/.test(gradleText);
}

/**
 * Safely patches a standard Flutter-generated `android/app/build.gradle.kts` or
 * `android/app/build.gradle` to load `android/key.properties` for release builds
 * (falling back to debug signing locally when `key.properties` is absent).
 */
export function patchAndroidGradleSigning(filename: string, text: string): GradleSigningPatch {
  if (hasGradleKeyPropertiesSigning(text)) {
    return { edited: false, reason: "already-configured" };
  }

  const isKts = filename.endsWith(".kts");

  if (isKts) {
    const debugSigningRe = /signingConfig\s*=\s*signingConfigs\.getByName\("debug"\)/;
    if (!debugSigningRe.test(text) || !/\bbuildTypes\s*\{/.test(text)) {
      return {
        edited: false,
        reason: `Could not safely auto-patch ${filename}; configure key.properties release signing manually.`,
      };
    }

    const imports = [
      `import java.util.Properties`,
      `import java.io.FileInputStream`,
    ]
      .filter((imp) => !text.includes(imp))
      .join("\n");

    const loader = `
val keystoreProperties = Properties()
val keystorePropertiesFile = rootProject.file("key.properties")
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(FileInputStream(keystorePropertiesFile))
}
`;

    const signingBlock = `    signingConfigs {
        create("release") {
            keyAlias = keystoreProperties.getProperty("keyAlias")
            keyPassword = keystoreProperties.getProperty("keyPassword")
            storeFile = keystoreProperties.getProperty("storeFile")?.let { file(it) }
            storePassword = keystoreProperties.getProperty("storePassword")
        }
    }

    buildTypes {`;

    let updated = imports ? `${imports}\n${text}` : text;
    updated = updated.replace(/\bandroid\s*\{/, `${loader.trimStart()}\nandroid {`);
    updated = updated.replace(/\bbuildTypes\s*\{/, signingBlock);
    updated = updated.replace(
      debugSigningRe,
      `signingConfig = if (keystorePropertiesFile.exists()) signingConfigs.getByName("release") else signingConfigs.getByName("debug")`,
    );
    return { edited: true, content: updated };
  }

  // Groovy build.gradle
  const groovyDebugRe = /signingConfig\s*(?:=|\s)\s*signingConfigs\.debug\b/;
  if (!groovyDebugRe.test(text) || !/\bbuildTypes\s*\{/.test(text)) {
    return {
      edited: false,
      reason: `Could not safely auto-patch ${filename}; configure key.properties release signing manually.`,
    };
  }

  const groovyLoader = `def keystoreProperties = new Properties()
def keystorePropertiesFile = rootProject.file("key.properties")
if (keystorePropertiesFile.exists()) {
    keystorePropertiesFile.withReader("UTF-8") { reader ->
        keystoreProperties.load(reader)
    }
}

`;

  const groovySigningBlock = `    signingConfigs {
        release {
            keyAlias keystoreProperties["keyAlias"]
            keyPassword keystoreProperties["keyPassword"]
            storeFile keystoreProperties["storeFile"] ? file(keystoreProperties["storeFile"]) : null
            storePassword keystoreProperties["storePassword"]
        }
    }

    buildTypes {`;

  let updated = text.replace(/\bandroid\s*\{/, `${groovyLoader}android {`);
  updated = updated.replace(/\bbuildTypes\s*\{/, groovySigningBlock);
  updated = updated.replace(
    groovyDebugRe,
    `signingConfig keystorePropertiesFile.exists() ? signingConfigs.release : signingConfigs.debug`,
  );
  return { edited: true, content: updated };
}

/** Generates a standard `flutter_launcher_icons.yaml` pointing at the validated 1024x1024 icon. */
export function generateFlutterLauncherIconsConfig(iconPath: string, iconBackground: string): string {
  return `# Generated by storeduo. Run \`dart run flutter_launcher_icons\` to regenerate native icons.
flutter_launcher_icons:
  android: true
  ios: true
  remove_alpha_ios: true
  image_path: "${iconPath}"
  adaptive_icon_background: "${iconBackground}"
  adaptive_icon_foreground: "${iconPath}"
`;
}
