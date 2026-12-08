# One-Time Store Setup Checklist

Complete these once per app before the first automated upload succeeds.

## Google Play (Android)

1. **Google Play Console account** ($25 one-time fee): https://play.google.com/console
2. **Create the app** in Play Console with the exact **App ID** (package name, e.g. `com.yourname.yourapp`).
3. **First manual upload (Google Play rule):** Google Play requires the *very first* `.aab` for a brand-new app to be uploaded manually in the Console to register the package name and Play App Signing key.
   - Run the workflow once with **Actions → Store release → Run workflow** and set `play_track: none`.
   - Download the `app-release-aab` artifact from the GitHub Actions run and upload it once to Play Console's **Internal testing** track.
   - After that first upload, every future GitHub Actions run uploads automatically.
4. **Create a Google Cloud service account** with **Release Manager** permission in Play Console → *Users and permissions*, and download its JSON key for `PLAY_SERVICE_ACCOUNT_JSON`.
5. **Closed testing (personal accounts created after Nov 2023):** Google Play requires 12 opted-in testers for 14 days on a closed test track before granting Production access. Automated uploads to `internal` work immediately.

## App Store Connect (iOS)

1. **Apple Developer Program membership** ($99/year): https://developer.apple.com
2. **Register the Bundle ID** in Apple Developer → *Certificates, Identifiers & Profiles* → *Identifiers* using the exact **App ID** (e.g. `com.yourname.yourapp`).
3. **Create the App record** in App Store Connect → *Apps* → *New App*, selecting that Bundle ID.
4. **Create an App Store Connect API Key** in App Store Connect → *Users and Access* → *Integrations* → *App Store Connect API*:
   - Role: **App Manager** (or **Admin**).
   - Note the **Key ID** (`ASC_KEY_ID`) and **Issuer ID** (`ASC_ISSUER_ID`).
   - Download the `AuthKey_<KEY_ID>.p8` file once (`ASC_KEY_P8`).
5. **TestFlight builds:** Once the GitHub Actions `ios` job succeeds, the build appears in App Store Connect → *TestFlight* after Apple finishes processing (~5–15 minutes).
