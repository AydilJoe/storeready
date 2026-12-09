# One-Time Store Setup Checklist

Complete these once per app before the first automated upload succeeds.

## Google Play (Android)

1. **Google Play Console account** ($25 one-time fee): https://play.google.com/console
2. **Create the app** in Play Console with the exact **App ID** (package name, e.g. `com.yourname.yourapp`).
3. **First manual upload (Google Play rule):** Google Play requires the *very first* `.aab` for a brand-new app to be uploaded manually in the Console to register the package name and Play App Signing key.
   - Run the workflow once with **Actions → Store release → Run workflow** and set `play_track: none` (even if `PLAY_SERVICE_ACCOUNT_JSON` is not set yet, the workflow still builds and uploads the signed `app-release-aab` artifact and R8 `app-release-mapping` artifact).
   - Download `app-release-aab` from the GitHub Actions run and upload it once to Play Console's **Internal testing** track.
   - After that first upload, every future GitHub Actions run uploads automatically (along with the R8 mapping file for crash deobfuscation).
4. **Create a Google Cloud service account** with **Release Manager** permission in Play Console → *Users and permissions*, and download its JSON key for `PLAY_SERVICE_ACCOUNT_JSON`.
5. **Closed testing (personal accounts created after Nov 2023):** Google Play requires 12 opted-in testers for 14 days on a closed test track before granting Production access. Automated uploads to `internal` work immediately.

## App Store Connect (iOS)

### Optional: Test on your iPhone for free first (AltStore)
Before paying for the Apple Developer Program, you can verify your iOS build compiles and test it on a real iPhone:
1. Run **Actions → Store release → Run workflow** with `ios_lane: build-only` (needs no Apple secrets).
2. Download the `app-unsigned-ipa` (`App-unsigned.ipa`) artifact and sideload it with AltStore using a free Apple ID (valid for 7 days at a time).

### Paid App Store & TestFlight setup
1. **Apple Developer Program membership** ($99/year): https://developer.apple.com
2. **Register the Bundle ID** in Apple Developer → *Certificates, Identifiers & Profiles* → *Identifiers* using the exact **App ID** (e.g. `com.yourname.yourapp`).
3. **Create the App record** in App Store Connect → *Apps* → *New App*, selecting that Bundle ID.
4. **Create an App Store Connect API Key** in App Store Connect → *Users and Access* → *Integrations* → *App Store Connect API*:
   - Role: **App Manager** (or **Admin**).
   - Note the **Key ID** (`ASC_KEY_ID`) and **Issuer ID** (`ASC_ISSUER_ID`).
   - Download the `AuthKey_<KEY_ID>.p8` file once (`ASC_KEY_P8`).
5. **Dry-run or upload:**
   - Use `ios_lane: signed-ipa` to build, sign, and verify the `.ipa` (and download `app-signed-ipa` + `.dSYM.zip`) without uploading to Apple.
   - Use `ios_lane: testflight` (the default for tag/cadence/branch releases) to upload directly to TestFlight. Builds appear in App Store Connect → *TestFlight* after Apple finishes processing (~5–15 minutes).
