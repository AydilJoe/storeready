# GitHub Secrets & Signing Keys

**Security rules:**
- Never commit keystores, `.p8` keys, or service-account JSON files into the repository.
- Generate keys outside the repo (e.g. `~/.storeduo/<app-id>/`).
- Never echo or print secret values in logs or chat.

## Required Secrets

Run `npx storeduo secrets --check` to see which secrets are required and configured for the current repo.

### Android (5 secrets)

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded upload keystore (`.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias (e.g. `upload`) |
| `ANDROID_KEY_PASSWORD` | Key password (must match `ANDROID_KEYSTORE_PASSWORD` for PKCS12 keystores) |
| `PLAY_SERVICE_ACCOUNT_JSON` | Full JSON contents of the Google Play service account key (optional until ready for auto-upload; workflow still produces signed `.aab` artifact if unset) |

#### Generate an Android upload keystore (outside the repo)
```sh
mkdir -p ~/.storeduo
keytool -genkeypair -v \
  -keystore ~/.storeduo/upload.keystore \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias upload
```

#### Upload Android secrets with `gh`
```sh
base64 -w 0 ~/.storeduo/upload.keystore | gh secret set ANDROID_KEYSTORE_BASE64
# On macOS (BSD base64): base64 -i ~/.storeduo/upload.keystore | tr -d '\n' | gh secret set ANDROID_KEYSTORE_BASE64

gh secret set ANDROID_KEY_ALIAS --body "upload"
gh secret set ANDROID_KEYSTORE_PASSWORD   # prompts securely without echoing
gh secret set ANDROID_KEY_PASSWORD        # prompts securely without echoing
gh secret set PLAY_SERVICE_ACCOUNT_JSON < /path/to/play-service-account.json
```

### iOS (3 secrets)

Not needed for `ios_lane: build-only` (free AltStore sideloading). Required for `signed-ipa` and `testflight`.

| Secret | Value |
| --- | --- |
| `ASC_KEY_ID` | App Store Connect API Key ID (10 characters) |
| `ASC_ISSUER_ID` | App Store Connect Issuer ID (UUID) |
| `ASC_KEY_P8` | Contents of `AuthKey_<KEY_ID>.p8` — raw PEM text **or** base64-encoded (Fastfile auto-detects both) |

#### Upload iOS secrets with `gh`
```sh
gh secret set ASC_KEY_ID --body "<YOUR_KEY_ID>"
gh secret set ASC_ISSUER_ID --body "<YOUR_ISSUER_ID>"
gh secret set ASC_KEY_P8 < /path/to/AuthKey_XXXXXXXXXX.p8
```

## Verify
```sh
npx storeduo secrets --check
```
