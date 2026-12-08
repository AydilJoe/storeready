// Builds the files storeduo writes to a user's repo: a GitHub Actions
// workflow, a fastlane Fastfile and the Play "What's new" text.
//
// Pure: no I/O, so tests, the CLI and any future tool produce identical bytes.
// The workflow is the one in the "Ship a Capacitor app to the App Store and
// Google Play from GitHub" guide, trimmed down from Duitful's release pipeline.

export type PackageManager = "npm" | "pnpm" | "yarn" | "yarn-berry" | "bun" | "none";
export type ReleaseTrigger = "tag" | "branch";

export interface EasyModeAssets {
  assetPath: "assets" | "resources";
  iconBackground: string;
  splashBackground: string;
  splashBackgroundDark: string;
}

export interface SetupOptions {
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
  /** When releases run: on v* tags (default) or on push to a branch. */
  trigger?: ReleaseTrigger;
  /** Branch name when trigger === "branch" (default "main"). */
  releaseBranch?: string;
  /** Optional relative subfolder for monorepos (e.g. "apps/web"). */
  subdir?: string;
  /** Optional Easy Mode @capacitor/assets configuration. */
  assets?: EasyModeAssets;
}

export interface SecretSpec {
  name: string;
  platform: "android" | "ios";
  description: string;
}

export const WORKFLOW_PATH = ".github/workflows/storeduo.yml";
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
        description: "Full contents of the App Store Connect AuthKey_*.p8 file",
      },
    );
  }
  return list;
}

/** Returns a list of problems; empty means the options are safe to use. */
export function validateOptions(o: SetupOptions): string[] {
  const errors: string[] = [];
  if (!o.android && !o.ios) errors.push("Pick at least one platform.");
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
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(o.playLanguage ?? "")) {
    errors.push("The Play language must look like en-US.");
  }
  const trigger = o.trigger ?? "tag";
  if (trigger !== "tag" && trigger !== "branch") {
    errors.push('Trigger must be "tag" or "branch".');
  }
  if (trigger === "branch") {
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
  const files: GeneratedFile[] = [{ path: WORKFLOW_PATH, content: workflow(o) }];
  if (o.ios) files.push({ path: fastfilePath(subdir), content: FASTFILE });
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

function assetsCommand(o: SetupOptions, platform: "android" | "ios"): string {
  if (!o.assets) {
    return `npx --yes @capacitor/assets generate --${platform}`;
  }
  const a = o.assets;
  return [
    `npx --yes @capacitor/assets generate --${platform}`,
    `--assetPath ${a.assetPath}`,
    `--iconBackgroundColor '${a.iconBackground}'`,
    `--iconBackgroundColorDark '${a.iconBackground}'`,
    `--splashBackgroundColor '${a.splashBackground}'`,
    `--splashBackgroundColorDark '${a.splashBackgroundDark}'`,
  ].join(" ");
}

function webAndNative(o: SetupOptions, platform: "android" | "ios"): string {
  const committed = platform === "android" ? o.androidCommitted : o.iosCommitted;
  const add = committed ? "" : `\n          npx cap add ${platform}`;
  const title = committed ? `Build the web app and sync ${platform}/` : `Build the web app and generate ${platform}/`;
  return `      - name: ${title}
        run: |
          ${o.buildCommand.trim()}${add}
          ${assetsCommand(o, platform)}
          npx cap sync ${platform}`;
}

function workflow(o: SetupOptions): string {
  const trigger = o.trigger ?? "tag";
  const branch = o.releaseBranch ?? "main";
  const inputs: string[] = [];
  if (o.android && o.ios) {
    inputs.push(`      android:
        description: "Build Android"
        type: boolean
        default: true
      ios:
        description: "Build iOS"
        type: boolean
        default: true`);
  }
  if (o.android) {
    inputs.push(`      play_track:
        description: "Google Play track (none = only build the .aab)"
        type: choice
        default: internal
        options: [none, internal, alpha, beta, production]`);
  }
  const dispatch = inputs.length
    ? `  workflow_dispatch:         # or Actions -> Store release -> Run workflow
    inputs:
${inputs.join("\n")}`
    : `  workflow_dispatch:         # or Actions -> Store release -> Run workflow`;

  const pushTrigger =
    trigger === "branch"
      ? `  push:\n    branches: ["${branch}"]`
      : `  push:\n    tags: ["v*"]            # git tag v1.2.0 && git push origin v1.2.0`;

  const headerComment =
    trigger === "branch"
      ? `# Made by storeduo. Builds, signs and uploads the app on every push to ${branch}.`
      : `# Made by storeduo. Builds, signs and uploads the app on every v* tag.`;

  const jobs: string[] = [];
  if (o.android) jobs.push(androidJob(o));
  if (o.ios) jobs.push(iosJob(o));

  return `${headerComment}
name: Store release

on:
${pushTrigger}
${dispatch}

jobs:
${jobs.join("\n\n")}
`;
}

function jobIf(o: SetupOptions, platform: "android" | "ios"): string {
  return o.android && o.ios ? `\n    if: github.event_name != 'workflow_dispatch' || inputs.${platform}` : "";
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
  const defaultTrack = (o.trigger ?? "tag") === "branch" ? "internal" : "production";

  return `  android:${jobIf(o, "android")}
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

      - name: Build the signed bundle
        working-directory: ${androidDir}
        env:
          KEYSTORE_BASE64: \${{ secrets.ANDROID_KEYSTORE_BASE64 }}
          KEYSTORE_PASSWORD: \${{ secrets.ANDROID_KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.ANDROID_KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.ANDROID_KEY_PASSWORD }}
        run: |
          echo "$KEYSTORE_BASE64" | base64 -d > "$RUNNER_TEMP/upload.keystore"
          ./gradlew :app:bundleRelease --no-daemon \\
            -Pandroid.injected.signing.store.file="$RUNNER_TEMP/upload.keystore" \\
            -Pandroid.injected.signing.store.password="$KEYSTORE_PASSWORD" \\
            -Pandroid.injected.signing.key.alias="$KEY_ALIAS" \\
            -Pandroid.injected.signing.key.password="$KEY_PASSWORD"

      # Fails here if the bundle is not signed, and prints the certificate's
      # SHA-256 to compare with the upload key in Play Console.
      - name: Check the bundle is signed
        run: |
          AAB=android/app/build/outputs/bundle/release/app-release.aab
          jarsigner -verify "$AAB" | grep -q "jar verified" || { echo "::error::The bundle is not signed"; exit 1; }
          keytool -printcert -jarfile "$AAB" | grep -E "Owner|SHA256"

      - uses: actions/upload-artifact@v7
        with:
          name: app-release-aab
          path: ${aabArtifactPath}

      - uses: ruby/setup-ruby@v1
        if: env.TRACK != 'none'
        with:
          ruby-version: "3.3"

      - name: Upload to Google Play
        if: env.TRACK != 'none'
        env:
          PLAY_JSON: \${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}
        run: |
          printf '%s' "$PLAY_JSON" > "$RUNNER_TEMP/play.json"
          gem install fastlane -v ${FASTLANE_VERSION} --no-document
          fastlane run upload_to_play_store \\
            package_name:"$APP_ID" \\
            json_key:"$RUNNER_TEMP/play.json" \\
            aab:android/app/build/outputs/bundle/release/app-release.aab \\
            track:"$TRACK" \\
            release_status:completed \\
            metadata_path:fastlane/metadata/android \\
            skip_upload_metadata:true \\
            skip_upload_images:true \\
            skip_upload_screenshots:true

      - name: Delete the keys
        if: always()
        run: rm -f "$RUNNER_TEMP/upload.keystore" "$RUNNER_TEMP/play.json"`;
}

function iosJob(o: SetupOptions): string {
  return `  ios:${jobIf(o, "ios")}
    runs-on: xcode-27
    timeout-minutes: 60${jobDefaults(o)}
    env:
      LANG: en_US.UTF-8      # fastlane refuses to run without a UTF-8 locale
      LC_ALL: en_US.UTF-8
    steps:
      - uses: actions/checkout@v7
${nodeSetup(o)}

      - name: Pick the newest stable Xcode
        run: |
          XCODE=$(printf '%s\\n' /Applications/Xcode_*.app | grep -viE 'beta|_rc' | sort -V | tail -1)
          sudo xcode-select -s "$XCODE/Contents/Developer"
          xcodebuild -version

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

      - name: Build, sign and upload to TestFlight
        env:
          ASC_KEY_ID: \${{ secrets.ASC_KEY_ID }}
          ASC_ISSUER_ID: \${{ secrets.ASC_ISSUER_ID }}
          ASC_KEY_P8: \${{ secrets.ASC_KEY_P8 }}
        run: |
          gem install fastlane -v ${FASTLANE_VERSION} --no-document
          fastlane ios release_build

      - name: Keep the Xcode logs if it fails
        if: failure()
        uses: actions/upload-artifact@v7
        with:
          name: ios-build-logs
          path: ~/Library/Logs/gym`;
}

export const FASTFILE = `# Made by storeduo. Builds, signs and uploads the iPhone app to TestFlight.
# Runs on a throwaway GitHub macOS machine: it makes a new signing
# certificate on every run and revokes the old ones first.
require "json"

default_platform(:ios)

APP_ID = ENV.fetch("APP_ID") # read from the Capacitor config by the workflow

platform :ios do
  lane :release_build do
    key = app_store_connect_api_key(
      key_id: ENV.fetch("ASC_KEY_ID"),
      issuer_id: ENV.fetch("ASC_ISSUER_ID"),
      key_content: ENV.fetch("ASC_KEY_P8"),
    )

    setup_ci(force: true) # a temporary keychain for the certificate
    revoke_old_certificates
    get_certificates(
      api_key: key,
      keychain_path: File.expand_path("~/Library/Keychains/fastlane_tmp_keychain-db"),
      keychain_password: "",
    )
    get_provisioning_profile(api_key: key, app_identifier: APP_ID)

    profile_path = lane_context[SharedValues::SIGH_PROFILE_PATH]
    profile_name = lane_context[SharedValues::SIGH_NAME]
    team_id = Array(FastlaneCore::ProvisioningProfile.parse(profile_path)["TeamIdentifier"]).first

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
    version = JSON.parse(File.read("../package.json"))["version"]
    now = Time.now.utc
    build = "#{now.strftime('%y%m%d')}.#{now.strftime('%H%M').to_i}"

    # CocoaPods projects have a workspace; Swift Package Manager ones don't.
    xcode = if File.exist?("../ios/App/App.xcworkspace")
      { workspace: "ios/App/App.xcworkspace" }
    else
      { project: "ios/App/App.xcodeproj" }
    end

    build_app(
      **xcode,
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
      },
      output_directory: "build",
    )

    upload_to_testflight(api_key: key, skip_waiting_for_build_processing: true)
  end

  # Apple allows only a few distribution certificates per account. Keep the
  # newest, revoke the rest. Apps already on the App Store or in TestFlight
  # keep working. If a second app, a teammate or another machine signs with
  # the same Apple account, switch to fastlane match instead.
  private_lane :revoke_old_certificates do
    require "spaceship"
    Spaceship::ConnectAPI.token = Spaceship::ConnectAPI::Token.create(
      key_id: ENV.fetch("ASC_KEY_ID"),
      issuer_id: ENV.fetch("ASC_ISSUER_ID"),
      key: ENV.fetch("ASC_KEY_P8"),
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
`;
