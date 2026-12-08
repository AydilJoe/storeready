// The pull request description: what is in it, and what to do next.

import { type SetupOptions, WORKFLOW_PATH, FASTFILE_PATH, changelogPath } from "./generate";

export function pullRequestBody(o: SetupOptions, siteUrl?: string): string {
  const files = [
    `- \`${WORKFLOW_PATH}\`: builds, signs and uploads the app on every \`v*\` tag, or from **Actions → Store release → Run workflow**.`,
  ];
  if (o.ios) files.push(`- \`${FASTFILE_PATH}\`: signs the iPhone app with your App Store Connect API key and uploads it to TestFlight.`);
  if (o.android) files.push(`- \`${changelogPath(o.playLanguage)}\`: the "What's new" text sent to Google Play. Edit it before each release.`);

  const secrets: string[] = [];
  if (o.android) {
    secrets.push(
      "- [ ] `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`: your Android upload key",
      "- [ ] `PLAY_SERVICE_ACCOUNT_JSON`: the Google Play service account key",
    );
  }
  if (o.ios) secrets.push("- [ ] `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`: your App Store Connect API key");

  const next: string[] = [];
  if (o.android) {
    next.push(
      "- [ ] Create the app in Google Play Console and fill in App content and the store listing.",
      "- [ ] Run the workflow with **play_track = none**, download the `app-release-aab` artifact, and upload it by hand to Internal testing once. After that, the workflow uploads every release.",
      "- [ ] New personal Play accounts: run a closed test with at least 12 testers for 14 days, then apply for production access.",
    );
  }
  if (o.ios) {
    next.push(
      "- [ ] Register the bundle ID at developer.apple.com and create the app record in App Store Connect.",
      "- [ ] After the first TestFlight build, submit it for review in App Store Connect.",
    );
  }

  return `## What this adds

${files.join("\n")}

Nothing here holds a key or password. The workflow reads them from this repo's GitHub Secrets and deletes the key files when each build ends.

## Before the first release

Add these repository secrets (**Settings → Secrets and variables → Actions**):

${secrets.join("\n")}

Then, in the stores:

${next.join("\n")}

## Releasing

\`\`\`bash
npm version 1.2.0      # updates package.json, commits, and tags v1.2.0
git push --follow-tags
\`\`\`

Build numbers come from the clock, so you never edit them. The version must go up for every release the stores have already seen.

---
_Opened by ${siteUrl ? `[storeready](${siteUrl})` : "storeready"}._`;
}
