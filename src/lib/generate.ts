// Builds the files storeduo writes to a user's repo: a GitHub Actions
// release workflow, optional PR CI workflow, a fastlane Fastfile, and the
// Play "What's new" text.
//
// Pure: no I/O, so tests, the CLI and any future tool produce identical bytes.
// Hardened from Duitful's production Capacitor release pipeline.

export type PackageManager = "npm" | "pnpm" | "yarn" | "yarn-berry" | "bun" | "none";
export type ReleaseTrigger = "tag" | "branch" | "cadence";
export type AppRuntime = "capacitor" | "flutter";

export interface EasyModeAssets {
  assetPath: "assets" | "resources";
  iconBackground: string;
  splashBackground: string;
  splashBackgroundDark: string;
}

export interface SetupOptions {
  /** Target mobile runtime: "capacitor" (default) or "flutter". */
  runtime?: AppRuntime;
  /** Optional pinned Flutter SDK version (e.g. "3.29.0"); omitted uses stable channel. */
  flutterVersion?: string;
  android: boolean;
  ios: boolean;
  /** One shell line that builds the web app into the Capacitor webDir. */
  buildCommand: string;
  packageManager: PackageManager;
  /** Capacitor 9 needs Node.js 24, Capacitor 8 needs 22 (its CLI refuses older). */
  nodeVersion: "22" | "24";
  /** android/ is committed to the repo: sync it instead of generating it. */
  androidCommitted: boolean;
  /** ios/ is committed to the repo: sync it instead of generating it. */
  iosCommitted: boolean;
  /** Play Console default language, used for the release notes folder. */
  playLanguage: string;
  /**
   * When releases run:
   * - "tag" (default): on v* tags or manual Run workflow
   * - "branch": on every push to releaseBranch
   * - "cadence": Duitful-style — auto-release on minor version bumps, weekly
   *   schedule for patch bumps, v* tags, plus auto-tagging so nothing ships twice
   */
  trigger?: ReleaseTrigger;
  /** Branch name when trigger is "branch" or "cadence" (default "main"). */
  releaseBranch?: string;
  /** Optional relative subfolder for monorepos (e.g. "apps/web"). */
  subdir?: string;
  /** Optional Easy Mode @capacitor/assets configuration. */
  assets?: EasyModeAssets;
  /** Also emit a PR / main CI workflow (.github/workflows/storeduo-ci.yml). */
  ci?: boolean;
}

export interface SecretSpec {
  name: string;
  platform: "android" | "ios";
  description: string;
}

export const WORKFLOW_PATH = ".github/workflows/storeduo.yml";
export const CI_WORKFLOW_PATH = ".github/workflows/storeduo-ci.yml";
export const FASTFILE_PATH = "fastlane/Fastfile";
export const FASTLANE_VERSION = "2.242.0";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,100}$/;
const SUBDIR_RE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

export function changelogPath(playLanguage: string, subdir?: string): string {
  const base = `fastlane/metadata/android/${playLanguage}/changelogs/default.txt`;
  return subdir ? `${subdir}/${base}` : base;
}

export function fastfilePath(subdir?: string): string {
  return subdir ? `${subdir}/${FASTFILE_PATH}` : FASTFILE_PATH;
}

export function defaultOptions(): SetupOptions {
  return {
    android: true,
    ios: true,
    buildCommand: "npm run build",
    packageManager: "npm",
    nodeVersion: "24",
    androidCommitted: false,
    iosCommitted: false,
    playLanguage: "en-US",
    trigger: "tag",
    releaseBranch: "main",
  };
}

/** The build command a package manager would use for a `build` script. */
export function buildCommandFor(pm: PackageManager): string {
  switch (pm) {
    case "npm":
      return "npm run build";
    case "pnpm":
      return "pnpm run build";
    case "bun":
      return "bun run build";
    case "yarn":
    case "yarn-berry":
      return "yarn build";
    case "none":
      return 'echo "No build step"';
  }
}

export function requiredSecrets(o: Pick<SetupOptions, "android" | "ios">): SecretSpec[] {
  const list: SecretSpec[] = [];
  if (o.android) {
    list.push(
      {
        name: "ANDROID_KEYSTORE_BASE64",
        platform: "android",
        description: "Base64-encoded Android upload keystore (.jks / .keystore)",
      },
      {
        name: "ANDROID_KEYSTORE_PASSWORD",
        platform: "android",
        description: "Password for the Android upload keystore",
      },
      {
        name: "ANDROID_KEY_ALIAS",
        platform: "android",
        description: "Key alias inside the Android upload keystore",
      },
      {
        name: "ANDROID_KEY_PASSWORD",
        platform: "android",
        description: "Password for the Android signing key alias",
      },
      {
        name: "PLAY_SERVICE_ACCOUNT_JSON",
        platform: "android",
        description: "Google Play service account JSON key for uploading .aab bundles",
      },
    );
  }
  if (o.ios) {
    list.push(
      {
        name: "ASC_KEY_ID",
        platform: "ios",
        description: "App Store Connect API Key ID (10-character alphanumeric)",
      },
      {
        name: "ASC_ISSUER_ID",
        platform: "ios",
        description: "App Store Connect API Issuer ID (UUID)",
      },
      {
        name: "ASC_KEY_P8",
        platform: "ios",
        description: "Contents of AuthKey_*.p8 (raw PEM or base64-encoded)",
      },
    );
  }
  return list;
}

const FLUTTER_VERSION_RE = /^[A-Za-z0-9._-]{1,40}$/;

/** Returns a list of problems; empty means the options are safe to use. */
export function validateOptions(o: SetupOptions): string[] {
  const errors: string[] = [];
  const runtime = o.runtime ?? "capacitor";
  if (runtime !== "capacitor" && runtime !== "flutter") {
    errors.push('Runtime must be "capacitor" or "flutter".');
  }
  if (o.flutterVersion !== undefined && o.flutterVersion !== "") {
    if (!FLUTTER_VERSION_RE.test(o.flutterVersion)) {
      errors.push("Invalid Flutter version.");
    }
  }
  if (!o.android && !o.ios) errors.push("Pick at least one platform.");
  if (runtime !== "flutter") {
    const cmd = o.buildCommand ?? "";
    if (!cmd.trim()) errors.push("The build command is empty.");
    if (cmd.length > 200) errors.push("The build command is longer than 200 characters.");
    // One line only: it is written into a YAML block, and a line break or a
    // control character would change the workflow's structure.
    if (/[\u0000-\u001f\u007f]/.test(cmd)) errors.push("The build command must be a single line.");
    // GitHub would evaluate ${{ … }} itself, which is never what someone typing
    // a build command means.
    if (cmd.includes("${{")) errors.push("The build command can't contain ${{ … }}.");
    if (!["npm", "pnpm", "yarn", "yarn-berry", "bun", "none"].includes(o.packageManager)) {
      errors.push("Unknown package manager.");
    }
    if (!["22", "24"].includes(o.nodeVersion)) errors.push("Node.js must be 22 or 24.");
  }
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(o.playLanguage ?? "")) {
    errors.push("The Play language must look like en-US.");
  }
  const trigger = o.trigger ?? "tag";
  if (trigger !== "tag" && trigger !== "branch" && trigger !== "cadence") {
    errors.push('Trigger must be "tag", "branch", or "cadence".');
  }
  if (trigger === "branch" || trigger === "cadence") {
    const branch = o.releaseBranch ?? "main";
    if (!BRANCH_RE.test(branch) || branch.includes("..") || branch.startsWith("/") || branch.endsWith("/")) {
      errors.push("Invalid release branch name.");
    }
  }
  if (o.subdir !== undefined && o.subdir !== "") {
    if (!SUBDIR_RE.test(o.subdir) || o.subdir.split("/").some((p) => p === "." || p === "..")) {
      errors.push("Invalid subdir path.");
    }
  }
  if (o.assets) {
    if (o.assets.assetPath !== "assets" && o.assets.assetPath !== "resources") {
      errors.push('Asset path must be "assets" or "resources".');
    }
    for (const [label, value] of [
      ["iconBackground", o.assets.iconBackground],
      ["splashBackground", o.assets.splashBackground],
      ["splashBackgroundDark", o.assets.splashBackgroundDark],
    ] as const) {
      if (!HEX_COLOR_RE.test(value)) {
        errors.push(`${label} must be a 6-digit hex colour like #ffffff.`);
      }
    }
  }
  return errors;
}

export interface GeneratedFile {
  path: string;
  content: string;
}

export function generateFiles(o: SetupOptions): GeneratedFile[] {
  const problems = validateOptions(o);
  if (problems.length) throw new Error(problems.join(" "));
  const subdir = o.subdir || undefined;
  const isFlutter = (o.runtime ?? "capacitor") === "flutter";
  const files: GeneratedFile[] = [{ path: WORKFLOW_PATH, content: workflow(o) }];
  if (o.ci) files.push({ path: CI_WORKFLOW_PATH, content: ciWorkflow(o) });
  if (o.ios) files.push({ path: fastfilePath(subdir), content: isFlutter ? FLUTTER_FASTFILE : FASTFILE });
  if (o.android) files.push({ path: changelogPath(o.playLanguage, subdir), content: "Bug fixes and improvements.\n" });
  return files;
}

// ---------------------------------------------------------------------------

function nodeSetup(o: SetupOptions): string {
  const subdir = o.subdir || undefined;
  const lines = [
    `      - uses: actions/setup-node@v7`,
    `        with:`,
    `          node-version: ${o.nodeVersion}`,
  ];
  if (o.packageManager === "npm") {
    lines.push(`          cache: npm`);
    if (subdir) {
      lines.push(`          cache-dependency-path: ${subdir}/package-lock.json`);
    }
  }
  if (o.packageManager === "bun") {
    lines.push(`      - uses: oven-sh/setup-bun@v2`);
  }
  return lines.join("\n");
}

function install(o: SetupOptions): string {
  switch (o.packageManager) {
    case "npm":
      return `      - run: npm ci`;
    case "pnpm":
      return `      - name: Install dependencies
        run: |
          corepack enable
          pnpm install --frozen-lockfile`;
    case "yarn":
      return `      - name: Install dependencies
        run: |
          corepack enable
          yarn install --frozen-lockfile`;
    case "yarn-berry":
      return `      - name: Install dependencies
        run: |
          corepack enable
          yarn install --immutable`;
    case "bun":
      return `      - run: bun install --frozen-lockfile`;
    case "none":
      return `      - name: Install dependencies
        run: echo "No JS package manager lockfile"`;
  }
}

const READ_APP_ID = `      # The app ID lives only in capacitor.config.json (or .ts).
      - name: Read the app ID
        run: |
          ID=$(npx cap config --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).app.appId || ""')
          test -n "$ID" || { echo "::error::No appId in the Capacitor config"; exit 1; }
          echo "APP_ID=$ID" >> "$GITHUB_ENV"`;

function assetsSteps(o: SetupOptions, platform: "android" | "ios"): string {
  if (!o.assets) {
    return `          npx --yes @capacitor/assets generate --${platform}`;
  }
  const a = o.assets;
  const cmd = [
    `npx --yes @capacitor/assets generate --${platform}`,
    `--assetPath ${a.assetPath}`,
    `--iconBackgroundColor '${a.iconBackground}'`,
    `--iconBackgroundColorDark '${a.iconBackground}'`,
    `--splashBackgroundColor '${a.splashBackground}'`,
    `--splashBackgroundColorDark '${a.splashBackgroundDark}'`,
  ].join(" ");
  // @capacitor/assets exits 0 even when it finds no icons; fail loudly instead
  // of silently shipping Capacitor's placeholder icon.
  return `          set -o pipefail
          ${cmd} 2>&1 | tee "$RUNNER_TEMP/assets-${platform}.log"
          grep -q "CREATE ${platform} icon" "$RUNNER_TEMP/assets-${platform}.log" || {
            echo "::error::@capacitor/assets wrote no ${platform} icon — check ${a.assetPath}/logo.png."
            exit 1
          }`;
}

function webAndNative(o: SetupOptions, platform: "android" | "ios"): string {
  const committed = platform === "android" ? o.androidCommitted : o.iosCommitted;
  const add = committed ? "" : `\n          npx cap add ${platform}`;
  const title = committed ? `Build the web app and sync ${platform}/` : `Build the web app and generate ${platform}/`;
  return `      - name: ${title}
        run: |
          ${o.buildCommand.trim()}${add}
${assetsSteps(o, platform)}
          npx cap sync ${platform}`;
}

function usesPrepareJob(o: SetupOptions): boolean {
  const trigger = o.trigger ?? "tag";
  return trigger === "tag" || trigger === "cadence";
}

function isFlutter(o: SetupOptions): boolean {
  return (o.runtime ?? "capacitor") === "flutter";
}

function versionFilePath(o: SetupOptions): string {
  const file = isFlutter(o) ? "pubspec.yaml" : "package.json";
  return o.subdir ? `${o.subdir}/${file}` : file;
}

function flutterSetup(o: SetupOptions): string {
  const lines = [
    `      - uses: subosito/flutter-action@v2`,
    `        with:`,
  ];
  if (o.flutterVersion) {
    lines.push(`          flutter-version: "${o.flutterVersion}"`);
  } else {
    lines.push(`          channel: stable`);
  }
  lines.push(`          cache: true`);
  return lines.join("\n");
}

function workflow(o: SetupOptions): string {
  const trigger = o.trigger ?? "tag";
  const branch = o.releaseBranch ?? "main";
  const versionPath = versionFilePath(o);
  const inputs: string[] = [];

  if (o.android && o.ios) {
    inputs.push(`      android:
        description: "Build Android (.aab)"
        type: boolean
        default: true
      ios:
        description: "Build iOS (.ipa)"
        type: boolean
        default: true`);
  }
  if (o.android) {
    inputs.push(`      play_track:
        description: "Google Play track (none = only build the .aab artifact)"
        type: choice
        default: internal
        options: [none, internal, alpha, beta, production]`);
  }
  if (o.ios) {
    inputs.push(`      ios_lane:
        description: "iOS lane (build-only needs no Apple account — emits unsigned IPA for AltStore)"
        type: choice
        default: testflight
        options: [build-only, signed-ipa, testflight]`);
  }
  if (trigger === "cadence") {
    inputs.push(`      mark_released:
        description: "Only tag the current version on ${branch} as released (build nothing)"
        type: boolean
        default: false`);
  }

  const dispatch = inputs.length
    ? `  workflow_dispatch:         # or Actions -> Store release -> Run workflow
    inputs:
${inputs.join("\n")}`
    : `  workflow_dispatch:         # or Actions -> Store release -> Run workflow`;

  let triggerBlock: string;
  let headerComment: string;
  if (trigger === "branch") {
    triggerBlock = `  push:\n    branches: ["${branch}"]`;
    headerComment = `# Made by storeduo. Builds, signs and uploads the app on every push to ${branch}.`;
  } else if (trigger === "cadence") {
    triggerBlock = `  push:
    tags: ["v*"]
    branches: ["${branch}"]
    paths: ["${versionPath}"]
  schedule:
    - cron: "17 3 * * 2"     # Weekly on Tuesday 03:17 UTC for patch bumps`;
    headerComment = `# Made by storeduo. Duitful-style release cadence: minor bumps on ${branch} ship immediately, patch bumps ship weekly, and v* tags ship on demand.`;
  } else {
    triggerBlock = `  push:\n    tags: ["v*"]            # git tag v1.2.0 && git push origin v1.2.0`;
    headerComment = `# Made by storeduo. Builds, signs and uploads the app on every v* tag.`;
  }

  const jobs: string[] = [];
  if (usesPrepareJob(o)) jobs.push(prepareJob(o));
  if (o.android) jobs.push(isFlutter(o) ? flutterAndroidJob(o) : androidJob(o));
  if (o.ios) jobs.push(isFlutter(o) ? flutterIosJob(o) : iosJob(o));
  if (trigger === "cadence") jobs.push(tagJob(o));

  return `${headerComment}
name: Store release

on:
${triggerBlock}
${dispatch}

concurrency:
  group: storeduo-\${{ github.ref }}
  cancel-in-progress: false

permissions:
  contents: read

jobs:
${jobs.join("\n\n")}
`;
}

function prepareJob(o: SetupOptions): string {
  const trigger = o.trigger ?? "tag";
  const flutter = isFlutter(o);
  const versionPath = versionFilePath(o);
  const readVersionCmd = flutter
    ? `version=$(sed -nE "s/^version:[[:space:]]*['\\"]?([0-9]+\\.[0-9]+\\.[0-9]+).*/\\1/p" "${versionPath}" | head -1)`
    : `version=$(node -p "require('./${versionPath}').version || ''")`;
  const readBeforeCmd = flutter
    ? `before=$(git show "$BEFORE_SHA:${versionPath}" | sed -nE "s/^version:[[:space:]]*['\\"]?([0-9]+\\.[0-9]+\\.[0-9]+).*/\\1/p" | head -1)`
    : `before=$(git show "$BEFORE_SHA:${versionPath}" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s).version||'')}catch{}})")`;

  const cadenceLogic =
    trigger === "cadence"
      ? `
          # Automatic runs ship only a version that is not tagged yet. A push to
          # the release branch needs a new minor version; patch bumps wait for
          # the weekly scheduled run.
          if [ "$GITHUB_EVENT_NAME" = "schedule" ] || { [ "$GITHUB_EVENT_NAME" = "push" ] && [ "$GITHUB_REF_TYPE" = "branch" ]; }; then
            if [ -n "$(git ls-remote --tags origin "refs/tags/v$version")" ]; then
              echo "v$version is already tagged, nothing to release."
              release=false
            elif [ "$GITHUB_EVENT_NAME" = "push" ]; then
              before=""
              if git fetch -q --depth=1 origin "$BEFORE_SHA" 2>/dev/null; then
                ${readBeforeCmd}
              fi
              if [ -n "$before" ] && [ "\${before%.*}" = "\${version%.*}" ]; then
                echo "Version $before -> $version is a patch bump: waits for the weekly scheduled release."
                release=false
              fi
            fi
          fi
          if [ "$GITHUB_EVENT_NAME" = "workflow_dispatch" ] && [ "$MARK_ONLY" = "true" ]; then
            echo "Only marking v$version as released: skipping builds."
            release=false
          fi`
      : "";

  const envBlock =
    trigger === "cadence"
      ? `
        env:
          BEFORE_SHA: \${{ github.event.before }}
          MARK_ONLY: \${{ inputs.mark_released }}`
      : "";

  return `  prepare:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs:
      version: \${{ steps.v.outputs.version }}
      release: \${{ steps.v.outputs.release }}
    steps:
      - uses: actions/checkout@v7
      # ${flutter ? "pubspec.yaml" : "package.json"} is the single source of truth for the release version.
      - name: Check version and release trigger
        id: v${envBlock}
        run: |
          ${readVersionCmd}
          test -n "$version" || { echo "::error::No version in ${versionPath}"; exit 1; }
          echo "version=$version" >> "$GITHUB_OUTPUT"
          echo "${versionPath} version: $version"
          if [ "$GITHUB_REF_TYPE" = "tag" ] && [ "$GITHUB_REF_NAME" != "v$version" ]; then
            echo "::error::Tag $GITHUB_REF_NAME does not match ${versionPath} ($version). Retag as v$version or bump ${versionPath}."
            exit 1
          fi
          release=true${cadenceLogic}
          echo "release=$release" >> "$GITHUB_OUTPUT"`;
}

function jobHeader(o: SetupOptions, platform: "android" | "ios"): string {
  const needsPrepare = usesPrepareJob(o);
  const lines: string[] = [];
  if (needsPrepare) lines.push(`    needs: prepare`);

  const conds: string[] = [];
  if (needsPrepare) conds.push(`needs.prepare.outputs.release == 'true'`);
  if (o.android && o.ios) conds.push(`(github.event_name != 'workflow_dispatch' || inputs.${platform})`);

  if (conds.length === 1) {
    lines.push(`    if: ${conds[0].replace(/^\((.*)\)$/, "$1")}`);
  } else if (conds.length > 1) {
    lines.push(`    if: ${conds.join(" && ")}`);
  }
  return lines.length ? `\n${lines.join("\n")}` : "";
}

function jobDefaults(o: SetupOptions): string {
  return o.subdir ? `\n    defaults:\n      run:\n        working-directory: ${o.subdir}` : "";
}

function androidJob(o: SetupOptions): string {
  const subdir = o.subdir || undefined;
  const androidDir = subdir ? `${subdir}/android` : "android";
  const aabArtifactPath = subdir
    ? `${subdir}/android/app/build/outputs/bundle/release/app-release.aab`
    : "android/app/build/outputs/bundle/release/app-release.aab";
  const mappingArtifactPath = subdir
    ? `${subdir}/android/app/build/outputs/mapping/release/mapping.txt`
    : "android/app/build/outputs/mapping/release/mapping.txt";
  const defaultTrack = (o.trigger ?? "tag") === "branch" ? "internal" : "production";

  return `  android:${jobHeader(o, "android")}
    runs-on: ubuntu-latest
    timeout-minutes: 40${jobDefaults(o)}
    env:
      TRACK: \${{ inputs.play_track || '${defaultTrack}' }}
    steps:
      - uses: actions/checkout@v7
${nodeSetup(o)}
      - uses: actions/setup-java@v6
        with:
          distribution: temurin
          java-version: 21
      - uses: gradle/actions/setup-gradle@v6

      # Fails in seconds with a readable list instead of 10 minutes into Gradle.
      - name: Check signing secrets are present
        env:
          KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          missing=""
          [ -n "$KEYSTORE_BASE64" ]   || missing="$missing ANDROID_KEYSTORE_BASE64"
          [ -n "$KEYSTORE_PASSWORD" ] || missing="$missing ANDROID_KEYSTORE_PASSWORD"
          [ -n "$KEY_ALIAS" ]         || missing="$missing ANDROID_KEY_ALIAS"
          [ -n "$KEY_PASSWORD" ]      || missing="$missing ANDROID_KEY_PASSWORD"
          if [ -n "$missing" ]; then
            echo "::error::Missing repo secret(s):$missing"
            exit 1
          fi

      # Decode and open the keystore before spending minutes building.
      - name: Verify the signing keystore
        env:
          KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          umask 077
          PW=$(printf '%s' "$KEYSTORE_PASSWORD" | tr -d '\\r\\n')
          ALIAS=$(printf '%s' "$KEY_ALIAS" | tr -d '\\r\\n')
          KEYPW=$(printf '%s' "$KEY_PASSWORD" | tr -d '\\r\\n')
          ks="$RUNNER_TEMP/upload.keystore"
          echo "$KEYSTORE_BASE64" | base64 -d > "$ks"
          test -s "$ks" || { echo "::error::ANDROID_KEYSTORE_BASE64 decoded to an empty file"; exit 1; }
          if ! keytool -list -keystore "$ks" -storepass "$PW" > /dev/null 2>&1; then
            echo "::error::ANDROID_KEYSTORE_PASSWORD does not open the keystore."
            exit 1
          fi
          if ! keytool -list -keystore "$ks" -storepass "$PW" -alias "$ALIAS" > /dev/null 2>&1; then
            echo "::error::Keystore opens, but has no alias matching ANDROID_KEY_ALIAS."
            exit 1
          fi
          type=$(keytool -list -keystore "$ks" -storepass "$PW" | sed -n 's/^Keystore type: //p')
          if [ "$type" = "PKCS12" ] && [ "$KEYPW" != "$PW" ]; then
            echo "::error::PKCS12 keystores use one password: set ANDROID_KEY_PASSWORD equal to ANDROID_KEYSTORE_PASSWORD."
            exit 1
          fi
          echo "Keystore ($type) opens; key '$ALIAS' found."

${install(o)}

${READ_APP_ID}

${webAndNative(o, "android")}

      # versionName from package.json; versionCode = minutes since
      # 1 Jan 2025 (UTC), so it always goes up and you never bump it.
      - name: Set the version
        working-directory: ${androidDir}
        run: |
          VERSION=$(node -p "require('../package.json').version")
          CODE=$(( ($(date -u +%s) - 1735689600) / 60 ))
          sed -i -E "s/versionCode [0-9]+/versionCode $CODE/; s/versionName \\"[^\\"]*\\"/versionName \\"$VERSION\\"/" app/build.gradle
          grep -E "versionCode|versionName" app/build.gradle
          echo "ANDROID_VERSION_CODE=$CODE" >> "$GITHUB_ENV"

      - name: Build the signed bundle
        working-directory: ${androidDir}
        env:
          KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          PW=$(printf '%s' "$KEYSTORE_PASSWORD" | tr -d '\\r\\n')
          ALIAS=$(printf '%s' "$KEY_ALIAS" | tr -d '\\r\\n')
          KEYPW=$(printf '%s' "$KEY_PASSWORD" | tr -d '\\r\\n')
          ./gradlew :app:bundleRelease --no-daemon --console=plain \\
            -Pandroid.injected.signing.store.file="$RUNNER_TEMP/upload.keystore" \\
            -Pandroid.injected.signing.store.password="$PW" \\
            -Pandroid.injected.signing.key.alias="$ALIAS" \\
            -Pandroid.injected.signing.key.password="$KEYPW"

      # jarsigner exits 0 even for an unsigned bundle, so check its output.
      - name: Check the bundle is signed
        run: |
          AAB=android/app/build/outputs/bundle/release/app-release.aab
          test -f "$AAB" || { echo "::error::$AAB was not produced"; exit 1; }
          out=$(jarsigner -verify "$AAB" 2>&1 || true)
          echo "$out" | head -5
          if ! echo "$out" | grep -q "jar verified" || echo "$out" | grep -qi "unsigned"; then
            echo "::error::The bundle is not signed"
            exit 1
          fi
          keytool -printcert -jarfile "$AAB" | grep -E "Owner|SHA256"
          ls -lh "$AAB"

      - uses: actions/upload-artifact@v7
        with:
          name: app-release-aab
          retention-days: 30
          if-no-files-found: error
          path: ${aabArtifactPath}

      - name: Upload the R8 mapping file
        uses: actions/upload-artifact@v7
        with:
          name: app-release-mapping
          retention-days: 30
          if-no-files-found: ignore
          path: ${mappingArtifactPath}

      - name: Prepare Google Play upload
        id: play
        env:
          PLAY_JSON: \${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}
        run: |
          if [ "$TRACK" = "none" ]; then echo "Play upload not requested."; exit 0; fi
          if [ -z "$PLAY_JSON" ]; then
            echo "::warning::PLAY_SERVICE_ACCOUNT_JSON is not set; skipping Google Play upload. Download the app-release-aab artifact to upload manually."
            exit 0
          fi
          umask 077
          printf '%s' "$PLAY_JSON" > "$RUNNER_TEMP/play.json"
          node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" "$RUNNER_TEMP/play.json" \\
            || { echo "::error::PLAY_SERVICE_ACCOUNT_JSON is not valid JSON."; exit 1; }
          echo "ready=1" >> "$GITHUB_OUTPUT"

      - uses: ruby/setup-ruby@v1
        if: steps.play.outputs.ready == '1'
        with:
          ruby-version: "3.3"

      - name: Upload to Google Play
        if: steps.play.outputs.ready == '1'
        run: |
          gem install fastlane -v ${FASTLANE_VERSION} --no-document
          mapping=android/app/build/outputs/mapping/release/mapping.txt
          extra=()
          [ -f "$mapping" ] && extra+=("mapping:$mapping")
          fastlane run upload_to_play_store \\
            package_name:"$APP_ID" \\
            json_key:"$RUNNER_TEMP/play.json" \\
            aab:android/app/build/outputs/bundle/release/app-release.aab \\
            "\${extra[@]}" \\
            track:"$TRACK" \\
            release_status:completed \\
            metadata_path:fastlane/metadata/android \\
            skip_upload_metadata:true \\
            skip_upload_images:true \\
            skip_upload_screenshots:true
          echo "Published Android versionCode $ANDROID_VERSION_CODE to Google Play ($TRACK)." >> "$GITHUB_STEP_SUMMARY"

      - name: Delete the keys
        if: always()
        run: rm -f "$RUNNER_TEMP/upload.keystore" "$RUNNER_TEMP/play.json"`;
}

function iosJob(o: SetupOptions): string {
  const subdir = o.subdir || undefined;
  const unsignedIpaPath = subdir ? `${subdir}/build/App-unsigned.ipa` : "build/App-unsigned.ipa";
  const signedIpaPath = subdir ? `${subdir}/build/App.ipa` : "build/App.ipa";
  const dsymPath = subdir ? `${subdir}/build/*.dSYM.zip` : "build/*.dSYM.zip";

  return `  ios:${jobHeader(o, "ios")}
    runs-on: xcode-27
    timeout-minutes: 60${jobDefaults(o)}
    env:
      LANG: en_US.UTF-8      # fastlane refuses to run without a UTF-8 locale
      LC_ALL: en_US.UTF-8
      FASTLANE_SKIP_UPDATE_CHECK: "1"
      FASTLANE_HIDE_CHANGELOG: "1"
      FASTLANE_XCODEBUILD_SETTINGS_TIMEOUT: "120"
      IOS_LANE: \${{ inputs.ios_lane || 'testflight' }}
    steps:
      - uses: actions/checkout@v7
${nodeSetup(o)}

      - name: Pick the newest stable Xcode
        run: |
          XCODE=$(printf '%s\\n' /Applications/Xcode_*.app | grep -viE 'beta|_rc|release_candidate' | sort -V | tail -1)
          if [ -z "$XCODE" ]; then echo "::error::No stable Xcode found on this runner"; exit 1; fi
          sudo xcode-select -s "$XCODE/Contents/Developer"
          MAJOR=$(xcodebuild -version | head -1 | sed -E 's/Xcode ([0-9]+).*/\\1/')
          xcodebuild -version
          if [ "$MAJOR" -lt 27 ]; then
            echo "::error::Xcode $MAJOR is below the App Store minimum (27, ITMS-90725)."
            exit 1
          fi

      # Fails in seconds instead of 15 minutes into fastlane. Skipped for
      # build-only, which needs no Apple Developer account.
      - name: Check signing secrets are present
        if: env.IOS_LANE != 'build-only'
        env:
          ASC_KEY_ID: \${{ secrets.ASC_KEY_ID }}
          ASC_ISSUER_ID: \${{ secrets.ASC_ISSUER_ID }}
          ASC_KEY_P8: \${{ secrets.ASC_KEY_P8 }}
        run: |
          missing=""
          [ -n "$ASC_KEY_ID" ]    || missing="$missing ASC_KEY_ID"
          [ -n "$ASC_ISSUER_ID" ] || missing="$missing ASC_ISSUER_ID"
          [ -n "$ASC_KEY_P8" ]    || missing="$missing ASC_KEY_P8"
          if [ -n "$missing" ]; then
            echo "::error::Missing repo secret(s):$missing"
            exit 1
          fi

${install(o)}

${READ_APP_ID}

${webAndNative(o, "ios")}

      # Answers Apple's export-compliance question for every build. Only
      # true if the app uses no encryption beyond HTTPS.
      - name: Patch Info.plist
        run: |
          PLIST=ios/App/App/Info.plist
          /usr/libexec/PlistBuddy -c "Set :ITSAppUsesNonExemptEncryption false" "$PLIST" \\
            || /usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$PLIST"

      - uses: ruby/setup-ruby@v1
        with:
          ruby-version: "3.3"

      - name: Install fastlane
        run: gem install fastlane -v ${FASTLANE_VERSION} --no-document

      - name: Build unsigned IPA (no Apple account needed)
        if: env.IOS_LANE == 'build-only'
        run: fastlane ios build_only

      - name: Upload unsigned IPA (AltStore sideloading)
        if: env.IOS_LANE == 'build-only'
        uses: actions/upload-artifact@v7
        with:
          name: app-unsigned-ipa
          retention-days: 14
          if-no-files-found: error
          path: ${unsignedIpaPath}

      - name: Build, sign and upload to TestFlight
        if: env.IOS_LANE == 'testflight'
        env:
          ASC_KEY_ID: \${{ secrets.ASC_KEY_ID }}
          ASC_ISSUER_ID: \${{ secrets.ASC_ISSUER_ID }}
          ASC_KEY_P8: \${{ secrets.ASC_KEY_P8 }}
        run: fastlane ios release_build

      - name: Build and sign IPA (no upload)
        if: env.IOS_LANE == 'signed-ipa'
        env:
          ASC_KEY_ID: \${{ secrets.ASC_KEY_ID }}
          ASC_ISSUER_ID: \${{ secrets.ASC_ISSUER_ID }}
          ASC_KEY_P8: \${{ secrets.ASC_KEY_P8 }}
          STOREDUO_SKIP_UPLOAD: "1"
        run: fastlane ios release_build

      - name: Verify the signature
        if: env.IOS_LANE != 'build-only'
        run: |
          set -euo pipefail
          ipa=build/App.ipa
          test -f "$ipa" || { echo "::error::$ipa was not produced"; exit 1; }
          work=$(mktemp -d)
          unzip -q "$ipa" -d "$work"
          app="$work/Payload/App.app"
          codesign --verify --deep --strict "$app"
          codesign -dv "$app" 2>&1 | grep -E "Identifier|Authority=Apple Distribution|TeamIdentifier" || true
          ls -lh "$ipa"
          rm -rf "$work"

      - name: Upload the signed IPA
        if: env.IOS_LANE != 'build-only'
        uses: actions/upload-artifact@v7
        with:
          name: app-signed-ipa
          retention-days: 30
          if-no-files-found: error
          path: |
            ${signedIpaPath}
            ${dsymPath}

      - name: Keep the Xcode logs if it fails
        if: failure()
        uses: actions/upload-artifact@v7
        with:
          name: ios-build-logs
          retention-days: 7
          if-no-files-found: ignore
          path: |
            ~/Library/Logs/gym
            ~/Library/Logs/fastlane`;
}

function tagJob(o: SetupOptions): string {
  const branch = o.releaseBranch ?? "main";
  const needs = ["prepare"];
  if (o.android) needs.push("android");
  if (o.ios) needs.push("ios");

  const fullManualParts = ["needs.prepare.outputs.release == 'true'"];
  if (o.android && o.ios) fullManualParts.push("inputs.android", "inputs.ios");
  if (o.android) fullManualParts.push("inputs.play_track == 'production'");
  if (o.ios) fullManualParts.push("inputs.ios_lane == 'testflight'");

  const autoCond = `((github.event_name == 'schedule' || (github.event_name == 'push' && github.ref_type == 'branch')) && needs.prepare.outputs.release == 'true')`;
  const manualCond = `(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/${branch}' && (inputs.mark_released || (${fullManualParts.join(" && ")})))`;

  return `  # After an automatic release, or a full manual release from ${branch},
  # tag the commit v<version> so the weekly schedule never ships it twice.
  tag:
    needs: [${needs.join(", ")}]
    if: \${{ !cancelled() && !contains(needs.*.result, 'failure') && (${autoCond} || ${manualCond}) }}
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v7
      - name: Tag the release
        env:
          VERSION: \${{ needs.prepare.outputs.version }}
        run: |
          if [ -n "$(git ls-remote --tags origin "refs/tags/v$VERSION")" ]; then
            echo "v$VERSION is already tagged." >> "$GITHUB_STEP_SUMMARY"
            exit 0
          fi
          git tag "v$VERSION" "$GITHUB_SHA"
          git push origin "v$VERSION"
          echo "Tagged $GITHUB_SHA as v$VERSION." >> "$GITHUB_STEP_SUMMARY"`;
}

function flutterAndroidJob(o: SetupOptions): string {
  const subdir = o.subdir || undefined;
  const aabArtifactPath = subdir
    ? `${subdir}/build/app/outputs/bundle/release/app-release.aab`
    : "build/app/outputs/bundle/release/app-release.aab";
  const mappingArtifactPath = subdir
    ? `${subdir}/build/app/outputs/mapping/release/mapping.txt`
    : "build/app/outputs/mapping/release/mapping.txt";
  const defaultTrack = (o.trigger ?? "tag") === "branch" ? "internal" : "production";

  return `  android:${jobHeader(o, "android")}
    runs-on: ubuntu-latest
    timeout-minutes: 40${jobDefaults(o)}
    env:
      TRACK: \${{ inputs.play_track || '${defaultTrack}' }}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-java@v6
        with:
          distribution: temurin
          java-version: 21
      - uses: gradle/actions/setup-gradle@v6
${flutterSetup(o)}

      # Fails in seconds with a readable list instead of 10 minutes into Gradle.
      - name: Check signing secrets are present
        env:
          KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          missing=""
          [ -n "$KEYSTORE_BASE64" ]   || missing="$missing ANDROID_KEYSTORE_BASE64"
          [ -n "$KEYSTORE_PASSWORD" ] || missing="$missing ANDROID_KEYSTORE_PASSWORD"
          [ -n "$KEY_ALIAS" ]         || missing="$missing ANDROID_KEY_ALIAS"
          [ -n "$KEY_PASSWORD" ]      || missing="$missing ANDROID_KEY_PASSWORD"
          if [ -n "$missing" ]; then
            echo "::error::Missing repo secret(s):$missing"
            exit 1
          fi

      # Decode and open the keystore before spending minutes building.
      - name: Verify the signing keystore and write key.properties
        env:
          KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          umask 077
          PW=$(printf '%s' "$KEYSTORE_PASSWORD" | tr -d '\\r\\n')
          ALIAS=$(printf '%s' "$KEY_ALIAS" | tr -d '\\r\\n')
          KEYPW=$(printf '%s' "$KEY_PASSWORD" | tr -d '\\r\\n')
          ks="$RUNNER_TEMP/upload.keystore"
          echo "$KEYSTORE_BASE64" | base64 -d > "$ks"
          test -s "$ks" || { echo "::error::ANDROID_KEYSTORE_BASE64 decoded to an empty file"; exit 1; }
          if ! keytool -list -keystore "$ks" -storepass "$PW" > /dev/null 2>&1; then
            echo "::error::ANDROID_KEYSTORE_PASSWORD does not open the keystore."
            exit 1
          fi
          if ! keytool -list -keystore "$ks" -storepass "$PW" -alias "$ALIAS" > /dev/null 2>&1; then
            echo "::error::Keystore opens, but has no alias matching ANDROID_KEY_ALIAS."
            exit 1
          fi
          type=$(keytool -list -keystore "$ks" -storepass "$PW" | sed -n 's/^Keystore type: //p')
          if [ "$type" = "PKCS12" ] && [ "$KEYPW" != "$PW" ]; then
            echo "::error::PKCS12 keystores use one password: set ANDROID_KEY_PASSWORD equal to ANDROID_KEYSTORE_PASSWORD."
            exit 1
          fi
          cat > android/key.properties <<EOF
          storePassword=$PW
          keyPassword=$KEYPW
          keyAlias=$ALIAS
          storeFile=$ks
          EOF
          echo "Keystore ($type) opens; key '$ALIAS' found."

      - name: Read the app ID
        run: |
          gradle=""
          [ -f android/app/build.gradle.kts ] && gradle="android/app/build.gradle.kts"
          [ -z "$gradle" ] && [ -f android/app/build.gradle ] && gradle="android/app/build.gradle"
          test -n "$gradle" || { echo "::error::Missing android/app/build.gradle(.kts)"; exit 1; }
          ID=$(sed -nE 's/.*applicationId[[:space:]]*=?[[:space:]]*([^[:space:]]+).*/\\1/p' "$gradle" | tr -d '"' | tr -d "'" | head -1)
          test -n "$ID" || { echo "::error::No applicationId found in $gradle"; exit 1; }
          echo "APP_ID=$ID" >> "$GITHUB_ENV"

      - name: Install Flutter dependencies
        run: flutter pub get

      # versionName from pubspec.yaml; versionCode = minutes since
      # 1 Jan 2025 (UTC), so it always goes up and you never bump it.
      - name: Build the signed bundle
        run: |
          VERSION=$(sed -nE "s/^version:[[:space:]]*['\\"]?([0-9]+\\.[0-9]+\\.[0-9]+).*/\\1/p" pubspec.yaml | head -1)
          test -n "$VERSION" || { echo "::error::No version in pubspec.yaml"; exit 1; }
          CODE=$(( ($(date -u +%s) - 1735689600) / 60 ))
          echo "ANDROID_VERSION_CODE=$CODE" >> "$GITHUB_ENV"
          flutter build appbundle --release --build-name="$VERSION" --build-number="$CODE"

      # jarsigner exits 0 even for an unsigned bundle, so check its output.
      - name: Check the bundle is signed
        run: |
          AAB=build/app/outputs/bundle/release/app-release.aab
          test -f "$AAB" || { echo "::error::$AAB was not produced"; exit 1; }
          out=$(jarsigner -verify "$AAB" 2>&1 || true)
          echo "$out" | head -5
          if ! echo "$out" | grep -q "jar verified" || echo "$out" | grep -qi "unsigned"; then
            echo "::error::The bundle is not signed — check that android/app/build.gradle(.kts) loads key.properties for release signing."
            exit 1
          fi
          cert=$(keytool -printcert -jarfile "$AAB")
          if echo "$cert" | grep -q "CN=Android Debug"; then
            echo "::error::The bundle was signed with the Android Debug key — configure android/app/build.gradle(.kts) to use key.properties for release."
            exit 1
          fi
          echo "$cert" | grep -E "Owner|SHA256"
          ls -lh "$AAB"

      - uses: actions/upload-artifact@v7
        with:
          name: app-release-aab
          retention-days: 30
          if-no-files-found: error
          path: ${aabArtifactPath}

      - name: Upload the R8 mapping file
        uses: actions/upload-artifact@v7
        with:
          name: app-release-mapping
          retention-days: 30
          if-no-files-found: ignore
          path: ${mappingArtifactPath}

      - name: Prepare Google Play upload
        id: play
        env:
          PLAY_JSON: \${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}
        run: |
          if [ "$TRACK" = "none" ]; then echo "Play upload not requested."; exit 0; fi
          if [ -z "$PLAY_JSON" ]; then
            echo "::warning::PLAY_SERVICE_ACCOUNT_JSON is not set; skipping Google Play upload. Download the app-release-aab artifact to upload manually."
            exit 0
          fi
          umask 077
          printf '%s' "$PLAY_JSON" > "$RUNNER_TEMP/play.json"
          python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$RUNNER_TEMP/play.json" \\
            || { echo "::error::PLAY_SERVICE_ACCOUNT_JSON is not valid JSON."; exit 1; }
          echo "ready=1" >> "$GITHUB_OUTPUT"

      - uses: ruby/setup-ruby@v1
        if: steps.play.outputs.ready == '1'
        with:
          ruby-version: "3.3"

      - name: Upload to Google Play
        if: steps.play.outputs.ready == '1'
        run: |
          gem install fastlane -v ${FASTLANE_VERSION} --no-document
          mapping=build/app/outputs/mapping/release/mapping.txt
          extra=()
          [ -f "$mapping" ] && extra+=("mapping:$mapping")
          fastlane run upload_to_play_store \\
            package_name:"$APP_ID" \\
            json_key:"$RUNNER_TEMP/play.json" \\
            aab:build/app/outputs/bundle/release/app-release.aab \\
            "\${extra[@]}" \\
            track:"$TRACK" \\
            release_status:completed \\
            metadata_path:fastlane/metadata/android \\
            skip_upload_metadata:true \\
            skip_upload_images:true \\
            skip_upload_screenshots:true
          echo "Published Android versionCode $ANDROID_VERSION_CODE to Google Play ($TRACK)." >> "$GITHUB_STEP_SUMMARY"

      - name: Delete the keys
        if: always()
        run: rm -f "$RUNNER_TEMP/upload.keystore" "$RUNNER_TEMP/play.json" android/key.properties`;
}

function flutterIosJob(o: SetupOptions): string {
  const subdir = o.subdir || undefined;
  const unsignedIpaPath = subdir ? `${subdir}/build/Runner-unsigned.ipa` : "build/Runner-unsigned.ipa";
  const signedIpaPath = subdir ? `${subdir}/build/Runner.ipa` : "build/Runner.ipa";
  const dsymPath = subdir ? `${subdir}/build/*.dSYM.zip` : "build/*.dSYM.zip";

  return `  ios:${jobHeader(o, "ios")}
    runs-on: xcode-27
    timeout-minutes: 60${jobDefaults(o)}
    env:
      LANG: en_US.UTF-8      # fastlane refuses to run without a UTF-8 locale
      LC_ALL: en_US.UTF-8
      FASTLANE_SKIP_UPDATE_CHECK: "1"
      FASTLANE_HIDE_CHANGELOG: "1"
      FASTLANE_XCODEBUILD_SETTINGS_TIMEOUT: "120"
      IOS_LANE: \${{ inputs.ios_lane || 'testflight' }}
    steps:
      - uses: actions/checkout@v7
${flutterSetup(o)}

      - name: Pick the newest stable Xcode
        run: |
          XCODE=$(printf '%s\\n' /Applications/Xcode_*.app | grep -viE 'beta|_rc|release_candidate' | sort -V | tail -1)
          if [ -z "$XCODE" ]; then echo "::error::No stable Xcode found on this runner"; exit 1; fi
          sudo xcode-select -s "$XCODE/Contents/Developer"
          MAJOR=$(xcodebuild -version | head -1 | sed -E 's/Xcode ([0-9]+).*/\\1/')
          xcodebuild -version
          if [ "$MAJOR" -lt 27 ]; then
            echo "::error::Xcode $MAJOR is below the App Store minimum (27, ITMS-90725)."
            exit 1
          fi

      # Fails in seconds instead of 15 minutes into fastlane. Skipped for
      # build-only, which needs no Apple Developer account.
      - name: Check signing secrets are present
        if: env.IOS_LANE != 'build-only'
        env:
          ASC_KEY_ID: \${{ secrets.ASC_KEY_ID }}
          ASC_ISSUER_ID: \${{ secrets.ASC_ISSUER_ID }}
          ASC_KEY_P8: \${{ secrets.ASC_KEY_P8 }}
        run: |
          missing=""
          [ -n "$ASC_KEY_ID" ]    || missing="$missing ASC_KEY_ID"
          [ -n "$ASC_ISSUER_ID" ] || missing="$missing ASC_ISSUER_ID"
          [ -n "$ASC_KEY_P8" ]    || missing="$missing ASC_KEY_P8"
          if [ -n "$missing" ]; then
            echo "::error::Missing repo secret(s):$missing"
            exit 1
          fi

      - name: Read the iOS bundle ID
        run: |
          PBX=ios/Runner.xcodeproj/project.pbxproj
          test -f "$PBX" || { echo "::error::Missing $PBX"; exit 1; }
          ID=$(sed -nE 's/.*PRODUCT_BUNDLE_IDENTIFIER = "?([^";]+)"?;.*/\\1/p' "$PBX" | grep -v '[$](' | grep -viE 'Tests$' | awk '{ print length($0) " " $0 }' | sort -n | head -1 | cut -d' ' -f2-)
          test -n "$ID" || { echo "::error::No PRODUCT_BUNDLE_IDENTIFIER found in $PBX"; exit 1; }
          echo "APP_ID=$ID" >> "$GITHUB_ENV"

      - name: Install Flutter dependencies and build iOS assets
        run: |
          VERSION=$(sed -nE "s/^version:[[:space:]]*['\\"]?([0-9]+\\.[0-9]+\\.[0-9]+).*/\\1/p" pubspec.yaml | head -1)
          test -n "$VERSION" || { echo "::error::No version in pubspec.yaml"; exit 1; }
          CODE=$(( ($(date -u +%s) - 1735689600) / 60 ))
          flutter pub get
          flutter build ios --release --no-codesign --build-name="$VERSION" --build-number="$CODE"

      # Answers Apple's export-compliance question for every build. Only
      # true if the app uses no encryption beyond HTTPS.
      - name: Patch Info.plist
        run: |
          PLIST=ios/Runner/Info.plist
          /usr/libexec/PlistBuddy -c "Set :ITSAppUsesNonExemptEncryption false" "$PLIST" \\
            || /usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$PLIST"

      - uses: ruby/setup-ruby@v1
        with:
          ruby-version: "3.3"

      - name: Install fastlane
        run: gem install fastlane -v ${FASTLANE_VERSION} --no-document

      - name: Build unsigned IPA (no Apple account needed)
        if: env.IOS_LANE == 'build-only'
        run: fastlane ios build_only

      - name: Upload unsigned IPA (AltStore sideloading)
        if: env.IOS_LANE == 'build-only'
        uses: actions/upload-artifact@v7
        with:
          name: app-unsigned-ipa
          retention-days: 14
          if-no-files-found: error
          path: ${unsignedIpaPath}

      - name: Build, sign and upload to TestFlight
        if: env.IOS_LANE == 'testflight'
        env:
          ASC_KEY_ID: \${{ secrets.ASC_KEY_ID }}
          ASC_ISSUER_ID: \${{ secrets.ASC_ISSUER_ID }}
          ASC_KEY_P8: \${{ secrets.ASC_KEY_P8 }}
        run: fastlane ios release_build

      - name: Build and sign IPA (no upload)
        if: env.IOS_LANE == 'signed-ipa'
        env:
          ASC_KEY_ID: \${{ secrets.ASC_KEY_ID }}
          ASC_ISSUER_ID: \${{ secrets.ASC_ISSUER_ID }}
          ASC_KEY_P8: \${{ secrets.ASC_KEY_P8 }}
          STOREDUO_SKIP_UPLOAD: "1"
        run: fastlane ios release_build

      - name: Verify the signature
        if: env.IOS_LANE != 'build-only'
        run: |
          set -euo pipefail
          ipa=build/Runner.ipa
          test -f "$ipa" || { echo "::error::$ipa was not produced"; exit 1; }
          work=$(mktemp -d)
          unzip -q "$ipa" -d "$work"
          app="$work/Payload/Runner.app"
          codesign --verify --deep --strict "$app"
          codesign -dv "$app" 2>&1 | grep -E "Identifier|Authority=Apple Distribution|TeamIdentifier" || true
          ls -lh "$ipa"
          rm -rf "$work"

      - name: Upload the signed IPA
        if: env.IOS_LANE != 'build-only'
        uses: actions/upload-artifact@v7
        with:
          name: app-signed-ipa
          retention-days: 30
          if-no-files-found: error
          path: |
            ${signedIpaPath}
            ${dsymPath}

      - name: Keep the Xcode logs if it fails
        if: failure()
        uses: actions/upload-artifact@v7
        with:
          name: ios-build-logs
          retention-days: 7
          if-no-files-found: ignore
          path: |
            ~/Library/Logs/gym
            ~/Library/Logs/fastlane`;
}

function ciWorkflow(o: SetupOptions): string {
  if (isFlutter(o)) return flutterCiWorkflow(o);
  const branch = o.releaseBranch ?? "main";
  const subdir = o.subdir || undefined;
  const androidDir = subdir ? `${subdir}/android` : "android";

  const jobs: string[] = [];
  if (o.android) {
    jobs.push(`  android:
    runs-on: ubuntu-latest
    timeout-minutes: 40${jobDefaults(o)}
    steps:
      - uses: actions/checkout@v7
${nodeSetup(o)}
      - uses: actions/setup-java@v6
        with:
          distribution: temurin
          java-version: 21
      - uses: gradle/actions/setup-gradle@v6
${install(o)}

${webAndNative(o, "android")}

      - name: Build unsigned Android release bundle
        working-directory: ${androidDir}
        run: ./gradlew :app:bundleRelease --no-daemon --console=plain

      - name: Check minSdkVersion >= 24
        working-directory: ${androidDir}
        run: |
          if [ -f variables.gradle ]; then
            min_sdk=$(sed -n 's/.*minSdkVersion *= *\\([0-9][0-9]*\\).*/\\1/p' variables.gradle | head -1)
            if [ -n "$min_sdk" ] && [ "$min_sdk" -lt 24 ]; then
              echo "::error::minSdkVersion is $min_sdk (Google Play requires >= 24)"
              exit 1
            fi
          fi`);
  } else {
    // iOS-only repo: verify the web build on every PR without spending macOS minutes
    jobs.push(`  web:
    runs-on: ubuntu-latest
    timeout-minutes: 15${jobDefaults(o)}
    steps:
      - uses: actions/checkout@v7
${nodeSetup(o)}
${install(o)}
      - name: Build web app
        run: ${o.buildCommand.trim()}`);
  }

  return `# Made by storeduo. Verifies web & native builds on every PR and push to ${branch}.
name: Store CI

on:
  pull_request:
  push:
    branches: ["${branch}"]

concurrency:
  group: storeduo-ci-\${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
${jobs.join("\n\n")}
`;
}

function flutterCiWorkflow(o: SetupOptions): string {
  const branch = o.releaseBranch ?? "main";
  const buildStep = o.android
    ? `
      - name: Build Android release APK
        run: flutter build apk --release`
    : "";

  const javaSetup = o.android
    ? `      - uses: actions/setup-java@v6
        with:
          distribution: temurin
          java-version: 21
      - uses: gradle/actions/setup-gradle@v6
`
    : "";

  return `# Made by storeduo. Verifies Flutter analysis, tests, and native builds on every PR and push to ${branch}.
name: Store CI

on:
  pull_request:
  push:
    branches: ["${branch}"]

concurrency:
  group: storeduo-ci-\${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

jobs:
  flutter:
    runs-on: ubuntu-latest
    timeout-minutes: 40${jobDefaults(o)}
    steps:
      - uses: actions/checkout@v7
${javaSetup}${flutterSetup(o)}
      - name: Install dependencies
        run: flutter pub get
      - name: Analyze
        run: flutter analyze
      - name: Run tests
        run: flutter test${buildStep}
`;
}

export const FASTFILE = `# Made by storeduo. Builds, signs and uploads the iPhone app to TestFlight.
# Runs on a throwaway GitHub macOS machine: it makes a new signing
# certificate on every run and revokes the old ones first.
require "base64"
require "fileutils"
require "json"
require "shellwords"

default_platform(:ios)

APP_ID = ENV.fetch("APP_ID") # read from the Capacitor config by the workflow
REPO_ROOT = File.expand_path("..", __dir__)
SIGNING_DIR = File.expand_path("~/storeduo-signing")

platform :ios do
  desc "Compile with signing disabled (no Apple account needed) and emit an unsigned IPA for AltStore"
  lane :build_only do
    xcode = xcode_target
    build_app(
      **xcode,
      scheme: "App",
      configuration: "Release",
      sdk: "iphonesimulator",
      destination: "generic/platform=iOS Simulator",
      skip_archive: true,
      skip_codesigning: true,
      xcargs: "CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO",
    )
    UI.success("build_only: simulator build succeeded.")

    ipa = package_unsigned_ipa(xcode)
    UI.success("Unsigned IPA for AltStore: #{ipa}")
  end

  desc "Archive, sign, and upload to TestFlight (or stop before upload when STOREDUO_SKIP_UPLOAD=1)"
  lane :release_build do
    key = asc_api_key

    setup_ci(force: true) # a temporary keychain for the certificate
    revoke_old_certificates
    get_certificates(
      api_key: key,
      development: false,
      output_path: SIGNING_DIR,
      keychain_path: File.expand_path("~/Library/Keychains/#{ENV['MATCH_KEYCHAIN_NAME'] || 'fastlane_tmp_keychain'}-db"),
      keychain_password: ENV["MATCH_KEYCHAIN_PASSWORD"] || "",
    )
    get_provisioning_profile(
      api_key: key,
      app_identifier: APP_ID,
      readonly: false,
      output_path: SIGNING_DIR,
    )

    profile_path = lane_context[SharedValues::SIGH_PROFILE_PATH]
    profile_name = lane_context[SharedValues::SIGH_NAME]
    team_id = Array(FastlaneCore::ProvisioningProfile.parse(profile_path)["TeamIdentifier"]).first
    UI.user_error!("sigh did not report a profile name") if profile_name.to_s.empty?
    UI.user_error!("sigh did not report a Team ID") if team_id.to_s.empty?

    update_code_signing_settings(
      path: "ios/App/App.xcodeproj",
      use_automatic_signing: false,
      team_id: team_id,
      targets: ["App"],
      bundle_identifier: APP_ID,
      code_sign_identity: "Apple Distribution",
      profile_name: profile_name,
    )

    # Version from package.json; build number = UTC date and time
    # (yymmdd.Hmm), so it always goes up and you never bump it.
    version = package_version
    build = utc_build_number

    build_app(
      **xcode_target,
      scheme: "App",
      configuration: "Release",
      export_method: "app-store",
      codesigning_identity: "Apple Distribution",
      xcargs: "MARKETING_VERSION=#{version} CURRENT_PROJECT_VERSION=#{build}",
      export_options: {
        method: "app-store",
        signingStyle: "manual",
        teamID: team_id,
        provisioningProfiles: { APP_ID => profile_name },
        uploadSymbols: true,
      },
      output_directory: "build",
      output_name: "App.ipa",
      clean: true,
    )

    if ENV["STOREDUO_SKIP_UPLOAD"] == "1"
      UI.success("Signed #{version} (#{build}) — IPA left in build/App.ipa, not uploaded.")
      next
    end

    upload_to_testflight(
      api_key: key,
      app_identifier: APP_ID,
      skip_waiting_for_build_processing: true,
    )
  end

  # Apple allows only a few distribution certificates per account. Keep the
  # newest, revoke the rest. Apps already on the App Store or in TestFlight
  # keep working. If a second app, a teammate or another machine signs with
  # the same Apple account, switch to fastlane match instead.
  private_lane :revoke_old_certificates do
    require "spaceship"
    raw = ENV.fetch("ASC_KEY_P8")
    p8 = raw.include?("BEGIN PRIVATE KEY") ? raw : Base64.decode64(raw)
    Spaceship::ConnectAPI.token = Spaceship::ConnectAPI::Token.create(
      key_id: ENV.fetch("ASC_KEY_ID"),
      issuer_id: ENV.fetch("ASC_ISSUER_ID"),
      key: p8,
    )
    certs = Spaceship::ConnectAPI::Certificate.all.select do |c|
      %w[DISTRIBUTION IOS_DISTRIBUTION].include?(c.certificate_type.to_s)
    end
    old = certs.sort_by { |c| c.expiration_date.to_s }.first([certs.count - 1, 0].max)
    old.each do |c|
      UI.important("Revoking old distribution certificate #{c.name} (expires #{c.expiration_date})")
      c.delete!
    end
  rescue StandardError => e
    UI.important("Skipped revoking old certificates: #{e.message}")
  end
end

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def xcode_target
  # CocoaPods projects have a workspace; Swift Package Manager ones don't.
  if File.exist?(File.join(REPO_ROOT, "ios/App/App.xcworkspace"))
    { workspace: "ios/App/App.xcworkspace" }
  else
    { project: "ios/App/App.xcodeproj" }
  end
end

def package_version
  JSON.parse(File.read(File.join(REPO_ROOT, "package.json")))["version"]
end

def utc_build_number
  now = Time.now.utc
  "#{now.strftime('%y%m%d')}.#{now.strftime('%H%M').to_i}"
end

def asc_api_key
  key_content = ENV["ASC_KEY_P8"].to_s
  UI.user_error!("ASC_KEY_P8 is empty") if key_content.strip.empty?
  raw_pem = key_content.include?("BEGIN PRIVATE KEY")
  app_store_connect_api_key(
    key_id: ENV.fetch("ASC_KEY_ID"),
    issuer_id: ENV.fetch("ASC_ISSUER_ID"),
    key_content: key_content,
    is_key_content_base64: !raw_pem,
    in_house: false,
  )
end

def package_unsigned_ipa(xcode)
  derived = File.join(REPO_ROOT, "build/ios-unsigned-dd")
  stage   = File.join(REPO_ROOT, "build/ios-unsigned-stage")
  out_dir = File.join(REPO_ROOT, "build")
  app     = File.join(derived, "Build/Products/Release-iphoneos/App.app")
  ipa     = File.join(out_dir, "App-unsigned.ipa")

  FileUtils.rm_rf([derived, stage, ipa])
  target_flag = xcode[:workspace] ? ["-workspace", File.join(REPO_ROOT, xcode[:workspace]).shellescape] : ["-project", File.join(REPO_ROOT, xcode[:project]).shellescape]

  sh([
    "xcodebuild",
    *target_flag,
    "-scheme", "App",
    "-configuration", "Release",
    "-sdk", "iphoneos",
    "-derivedDataPath", derived.shellescape,
    "CODE_SIGNING_ALLOWED=NO",
    "CODE_SIGNING_REQUIRED=NO",
    "CODE_SIGN_IDENTITY=",
    "CODE_SIGN_ENTITLEMENTS=",
    "DEVELOPMENT_TEAM=",
    "MARKETING_VERSION=#{package_version}",
    "CURRENT_PROJECT_VERSION=#{utc_build_number}",
    "build",
  ].join(" "))

  UI.user_error!("Unsigned build produced no App.app at #{app}") unless File.directory?(app)
  payload_app = File.join(stage, "Payload", "App.app")
  FileUtils.mkdir_p(File.dirname(payload_app))
  FileUtils.cp_r(app, payload_app)

  leftovers = Dir.glob(File.join(payload_app, "**", "{*.xcent,embedded.mobileprovision}")) +
              Dir.glob(File.join(payload_app, "**", "_CodeSignature"))
  leftovers.each { |p| FileUtils.rm_rf(p) }

  FileUtils.mkdir_p(out_dir)
  sh("cd #{stage.shellescape} && zip -qry #{ipa.shellescape} Payload")
  UI.user_error!("Failed to package #{ipa}") unless File.file?(ipa)
  FileUtils.rm_rf([derived, stage])
  ipa
end
`;

export const FLUTTER_FASTFILE = `# Made by storeduo. Builds, signs and uploads the Flutter iPhone app to TestFlight.
# Runs on a throwaway GitHub macOS machine: it makes a new signing
# certificate on every run and revokes the old ones first.
require "base64"
require "fileutils"
require "shellwords"

default_platform(:ios)

APP_ID = ENV.fetch("APP_ID") # read from ios/Runner.xcodeproj/project.pbxproj by the workflow
REPO_ROOT = File.expand_path("..", __dir__)
SIGNING_DIR = File.expand_path("~/storeduo-signing")

platform :ios do
  desc "Package the unsigned Flutter Runner.app (from flutter build ios --no-codesign) as an IPA for AltStore"
  lane :build_only do
    ipa = package_unsigned_runner_ipa
    UI.success("Unsigned IPA for AltStore: #{ipa}")
  end

  desc "Archive, sign, and upload to TestFlight (or stop before upload when STOREDUO_SKIP_UPLOAD=1)"
  lane :release_build do
    key = asc_api_key

    setup_ci(force: true) # a temporary keychain for the certificate
    revoke_old_certificates
    get_certificates(
      api_key: key,
      development: false,
      output_path: SIGNING_DIR,
      keychain_path: File.expand_path("~/Library/Keychains/#{ENV['MATCH_KEYCHAIN_NAME'] || 'fastlane_tmp_keychain'}-db"),
      keychain_password: ENV["MATCH_KEYCHAIN_PASSWORD"] || "",
    )
    get_provisioning_profile(
      api_key: key,
      app_identifier: APP_ID,
      readonly: false,
      output_path: SIGNING_DIR,
    )

    profile_path = lane_context[SharedValues::SIGH_PROFILE_PATH]
    profile_name = lane_context[SharedValues::SIGH_NAME]
    team_id = Array(FastlaneCore::ProvisioningProfile.parse(profile_path)["TeamIdentifier"]).first
    UI.user_error!("sigh did not report a profile name") if profile_name.to_s.empty?
    UI.user_error!("sigh did not report a Team ID") if team_id.to_s.empty?

    update_code_signing_settings(
      path: "ios/Runner.xcodeproj",
      use_automatic_signing: false,
      team_id: team_id,
      targets: ["Runner"],
      bundle_identifier: APP_ID,
      code_sign_identity: "Apple Distribution",
      profile_name: profile_name,
    )

    # App extensions (a home-screen widget, a share sheet) are signed the same
    # way, each with its own App Store profile. None found: nothing changes.
    profiles = { APP_ID => profile_name }
    app_extension_targets.each do |ext|
      get_provisioning_profile(
        api_key: key,
        app_identifier: ext[:bundle_id],
        readonly: false,
        output_path: SIGNING_DIR,
      )
      ext_profile = lane_context[SharedValues::SIGH_NAME]
      UI.user_error!("sigh did not report a profile name for #{ext[:bundle_id]}") if ext_profile.to_s.empty?
      update_code_signing_settings(
        path: "ios/Runner.xcodeproj",
        use_automatic_signing: false,
        team_id: team_id,
        targets: [ext[:name]],
        bundle_identifier: ext[:bundle_id],
        code_sign_identity: "Apple Distribution",
        profile_name: ext_profile,
      )
      profiles[ext[:bundle_id]] = ext_profile
    end

    version = pubspec_version
    build = utc_build_number

    build_app(
      **flutter_xcode_target,
      scheme: "Runner",
      configuration: "Release",
      export_method: "app-store",
      codesigning_identity: "Apple Distribution",
      # Swift Package plugins (Flutter's default) bring resource-bundle
      # targets that Xcode signs too: they need the team and manual signing
      # (they default to automatic, which clashes with Apple Distribution),
      # but no profile.
      xcargs: "MARKETING_VERSION=#{version} CURRENT_PROJECT_VERSION=#{build} DEVELOPMENT_TEAM=#{team_id} CODE_SIGN_STYLE=Manual",
      export_options: {
        method: "app-store",
        signingStyle: "manual",
        teamID: team_id,
        provisioningProfiles: profiles,
        uploadSymbols: true,
      },
      output_directory: "build",
      output_name: "Runner.ipa",
      clean: false,
    )

    if ENV["STOREDUO_SKIP_UPLOAD"] == "1"
      UI.success("Signed #{version} (#{build}) — IPA left in build/Runner.ipa, not uploaded.")
      next
    end

    upload_to_testflight(
      api_key: key,
      app_identifier: APP_ID,
      skip_waiting_for_build_processing: true,
    )
  end

  private_lane :revoke_old_certificates do
    require "spaceship"
    raw = ENV.fetch("ASC_KEY_P8")
    p8 = raw.include?("BEGIN PRIVATE KEY") ? raw : Base64.decode64(raw)
    Spaceship::ConnectAPI.token = Spaceship::ConnectAPI::Token.create(
      key_id: ENV.fetch("ASC_KEY_ID"),
      issuer_id: ENV.fetch("ASC_ISSUER_ID"),
      key: p8,
    )
    certs = Spaceship::ConnectAPI::Certificate.all.select do |c|
      %w[DISTRIBUTION IOS_DISTRIBUTION].include?(c.certificate_type.to_s)
    end
    old = certs.sort_by { |c| c.expiration_date.to_s }.first([certs.count - 1, 0].max)
    old.each do |c|
      UI.important("Revoking old distribution certificate #{c.name} (expires #{c.expiration_date})")
      c.delete!
    end
  rescue StandardError => e
    UI.important("Skipped revoking old certificates: #{e.message}")
  end
end

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def flutter_xcode_target
  if File.exist?(File.join(REPO_ROOT, "ios/Runner.xcworkspace"))
    { workspace: "ios/Runner.xcworkspace" }
  else
    { project: "ios/Runner.xcodeproj" }
  end
end

# Native targets in ios/Runner.xcodeproj that build an app extension, with
# their Release bundle IDs (each must start with the app's own ID).
def app_extension_targets
  require "xcodeproj"
  project = Xcodeproj::Project.open(File.join(REPO_ROOT, "ios/Runner.xcodeproj"))
  project.native_targets.select { |t| t.product_type.to_s == "com.apple.product-type.app-extension" }.map do |t|
    config = t.build_configurations.find { |c| c.name == "Release" }
    id = config ? config.build_settings["PRODUCT_BUNDLE_IDENTIFIER"].to_s : ""
    UI.user_error!("App extension #{t.name} has no Release PRODUCT_BUNDLE_IDENTIFIER") if id.empty? || id.include?("$(")
    UI.user_error!("App extension #{t.name} (#{id}) must start with #{APP_ID}.") unless id.start_with?("#{APP_ID}.")
    { name: t.name, bundle_id: id }
  end
end

def pubspec_version
  content = File.read(File.join(REPO_ROOT, "pubspec.yaml"))
  m = content.match(/^version:\\s*['"]?(\\d+\\.\\d+\\.\\d+)/)
  UI.user_error!("No version found in pubspec.yaml") unless m
  m[1]
end

def utc_build_number
  now = Time.now.utc
  "#{now.strftime('%y%m%d')}.#{now.strftime('%H%M').to_i}"
end

def asc_api_key
  key_content = ENV["ASC_KEY_P8"].to_s
  UI.user_error!("ASC_KEY_P8 is empty") if key_content.strip.empty?
  raw_pem = key_content.include?("BEGIN PRIVATE KEY")
  app_store_connect_api_key(
    key_id: ENV.fetch("ASC_KEY_ID"),
    issuer_id: ENV.fetch("ASC_ISSUER_ID"),
    key_content: key_content,
    is_key_content_base64: !raw_pem,
    in_house: false,
  )
end

def package_unsigned_runner_ipa
  app     = File.join(REPO_ROOT, "build/ios/iphoneos/Runner.app")
  stage   = File.join(REPO_ROOT, "build/ios-unsigned-stage")
  out_dir = File.join(REPO_ROOT, "build")
  ipa     = File.join(out_dir, "Runner-unsigned.ipa")

  UI.user_error!("Unsigned build produced no Runner.app at #{app}") unless File.directory?(app)
  FileUtils.rm_rf([stage, ipa])

  payload_app = File.join(stage, "Payload", "Runner.app")
  FileUtils.mkdir_p(File.dirname(payload_app))
  FileUtils.cp_r(app, payload_app)

  leftovers = Dir.glob(File.join(payload_app, "**", "{*.xcent,embedded.mobileprovision}")) +
              Dir.glob(File.join(payload_app, "**", "_CodeSignature"))
  leftovers.each { |p| FileUtils.rm_rf(p) }

  FileUtils.mkdir_p(out_dir)
  sh("cd #{stage.shellescape} && zip -qry #{ipa.shellescape} Payload")
  UI.user_error!("Failed to package #{ipa}") unless File.file?(ipa)
  FileUtils.rm_rf([stage])
  ipa
end
`;

