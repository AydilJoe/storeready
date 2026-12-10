// Pure store-review readiness checks (no I/O).
// Warnings only — never blockers — so users and AI agents know what Apple
// App Review and Google Play review look for before submitting.
// Guideline numbers verified against Apple App Review Guidelines and Google
// Play Developer Program Policies on 2026-12-08.

import type { AppKind } from "./appkind.js";
import { parsePubspec } from "./flutter.js";

export interface ReviewFinding {
  id:
    | "website-only"
    | "privacy-policy"
    | "account-deletion"
    | "payments"
    | "offline"
    | "pwa-service-worker"
    | "pwa-safe-area"
    | "ios-usage-descriptions";
  title: string;
  detail: string;
  guideline?: string;
}

export interface ReviewInput {
  kind: AppKind;
  packageJson?: string;
  pubspecYaml?: string;
  iosInfoPlist?: string;
  /** Recursive relative paths in the app directory. */
  tree?: string[];
  /** Optional sampled source text for finer auth detection (e.g. supabase auth.*). */
  sourceSample?: string;
  /** Optional index.html contents to check viewport-fit=cover safe-area support. */
  indexHtml?: string;
  /** Whether a PWA service worker or workbox plugin was detected. */
  hasServiceWorker?: boolean;
}

function parseDeps(pkgText: string | undefined): Record<string, string> {
  if (!pkgText) return {};
  try {
    const p = JSON.parse(pkgText) as Record<string, unknown>;
    const deps = (p.dependencies ?? {}) as Record<string, unknown>;
    const dev = (p.devDependencies ?? {}) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...dev, ...deps })) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

const FLUTTER_IOS_USAGE_KEYS: Array<{ pkgs: string[]; key: string; label: string }> = [
  { pkgs: ["camera", "mobile_scanner", "qr_code_scanner"], key: "NSCameraUsageDescription", label: "camera" },
  { pkgs: ["image_picker", "photo_manager", "wechat_assets_picker"], key: "NSPhotoLibraryUsageDescription", label: "photo library" },
  { pkgs: ["geolocator", "location"], key: "NSLocationWhenInUseUsageDescription", label: "location" },
  { pkgs: ["local_auth"], key: "NSFaceIDUsageDescription", label: "Face ID" },
  { pkgs: ["record", "speech_to_text", "flutter_sound"], key: "NSMicrophoneUsageDescription", label: "microphone" },
];

export function checkStoreReview(input: ReviewInput): ReviewFinding[] {
  const findings: ReviewFinding[] = [];
  const deps = parseDeps(input.packageJson);
  const depNames = Object.keys(deps);
  const pubspec = input.kind === "flutter" ? parsePubspec(input.pubspecYaml) : null;
  const pubDeps = pubspec ? [...pubspec.dependencies, ...pubspec.devDependencies] : [];
  const tree = input.tree ?? [];

  // 1. Website-only / minimum functionality risk (web apps only — Flutter ships a native binary)
  if (input.kind === "web-build" || input.kind === "static-html" || input.kind === "custom-web") {
    findings.push({
      id: "website-only",
      title: "Add native touches to avoid website-only rejection",
      detail:
        "Apple Guideline 4.2 and Google Play's webview-spam policy reject apps that feel like a repackaged website. Consider adding native touches such as @capacitor/splash-screen, @capacitor/status-bar, @capacitor/haptics, @capacitor/share, @capacitor/push-notifications, and Android hardware back-button handling via @capacitor/app.",
      guideline: "Apple 4.2 / Google Play Spam",
    });
  }

  // 2. Privacy policy
  const hasPrivacy = tree.some((p) => /privacy/i.test(p));
  if (!hasPrivacy) {
    findings.push({
      id: "privacy-policy",
      title: "No privacy policy page detected",
      detail:
        "Both the App Store and Google Play require a public privacy policy URL (and in-app access if you collect user data).",
      guideline: "Apple 5.1.1 / Google Play User Data",
    });
  }

  // 3. Account deletion
  const hasExplicitAuth =
    depNames.some(
      (d) =>
        d === "next-auth" ||
        d === "firebase" ||
        d.startsWith("@clerk/") ||
        d.startsWith("@auth0/") ||
        d === "lucia" ||
        d === "better-auth",
    ) ||
    (depNames.includes("@supabase/supabase-js") &&
      (!input.sourceSample || /\bauth\./.test(input.sourceSample))) ||
    pubDeps.some(
      (d) =>
        d === "firebase_auth" ||
        d === "supabase_flutter" ||
        d === "clerk_flutter" ||
        d === "auth0_flutter" ||
        d === "amplify_auth_cognito",
    );

  if (hasExplicitAuth) {
    findings.push({
      id: "account-deletion",
      title: "Auth detected: include in-app account deletion",
      detail:
        "If users can create an account in the app, Apple requires a way to initiate account deletion inside the app itself.",
      guideline: "Apple 5.1.1(v)",
    });
  }

  // 4. Payments / IAP
  const hasExternalPayments =
    depNames.some(
      (d) =>
        d === "stripe" ||
        d.startsWith("@stripe/") ||
        d.startsWith("@paypal/") ||
        d.startsWith("@lemonsqueezy/") ||
        d === "paddle-sdk",
    ) ||
    pubDeps.some(
      (d) => d === "flutter_stripe" || d === "razorpay_flutter" || d === "flutter_paypal" || d === "stripe_payment",
    );
  if (hasExternalPayments) {
    findings.push({
      id: "payments",
      title: "Payment SDK detected: check in-app purchase rules",
      detail:
        "Digital goods, subscriptions, and in-app unlocks sold inside the app must use Apple In-App Purchase and Google Play Billing. Physical goods and real-world services may use your own checkout.",
      guideline: "Apple 3.1.1 / Google Play Payments",
    });
  }

  // 5. Offline handling (web/Capacitor apps; Flutter apps are compiled locally by default)
  if (input.kind !== "flutter") {
    const hasOffline =
      input.hasServiceWorker ||
      tree.some((p) => /(^|\/)(sw|service-worker|offline)\./i.test(p) || /offline/i.test(p));
    if (!hasOffline) {
      findings.push({
        id: "offline",
        title: "No offline fallback detected",
        detail:
          "Show a friendly offline screen or cached state when the phone has no network connection, rather than a blank error page.",
        guideline: "Apple 2.1 / App Completeness",
      });
    }
  }

  // 6. PWA service worker inside Capacitor WebView
  if (
    input.kind !== "capacitor" &&
    input.kind !== "flutter" &&
    input.hasServiceWorker &&
    !(input.sourceSample && /\bisNativePlatform\s*\(/.test(input.sourceSample))
  ) {
    findings.push({
      id: "pwa-service-worker",
      title: "Service worker detected: skip registration inside Capacitor",
      detail:
        "Capacitor already bundles your web assets locally inside the app. Guard navigator.serviceWorker.register(...) with !window.Capacitor?.isNativePlatform() so a stale PWA cache does not serve old code after an app store update.",
    });
  }

  // 7. iOS notch / Android edge-to-edge safe areas (web/Capacitor only)
  if (
    input.kind !== "flutter" &&
    input.indexHtml &&
    /<meta[^>]+name=["']viewport["']/i.test(input.indexHtml) &&
    !/viewport-fit\s*=\s*cover/i.test(input.indexHtml)
  ) {
    findings.push({
      id: "pwa-safe-area",
      title: "Add viewport-fit=cover and safe-area insets for mobile screens",
      detail:
        'Add viewport-fit=cover to your <meta name="viewport"> tag and pad fixed headers/footers with env(safe-area-inset-top) / env(safe-area-inset-bottom) so UI is not clipped by iOS notches or Android system bars.',
      guideline: "Apple 4.0 / Design",
    });
  }

  // 8. Flutter iOS Info.plist permission usage descriptions
  if (input.kind === "flutter" && pubDeps.length > 0 && input.iosInfoPlist !== undefined) {
    const missing: string[] = [];
    for (const rule of FLUTTER_IOS_USAGE_KEYS) {
      if (rule.pkgs.some((p) => pubDeps.includes(p)) && !input.iosInfoPlist.includes(`<key>${rule.key}</key>`)) {
        missing.push(`${rule.key} (${rule.label})`);
      }
    }
    if (missing.length > 0) {
      findings.push({
        id: "ios-usage-descriptions",
        title: "Missing iOS Info.plist usage descriptions for detected Flutter plugins",
        detail: `App Store Connect rejects binaries missing usage strings for sensitive APIs. Add to ios/Runner/Info.plist: ${missing.join(", ")}.`,
        guideline: "Apple 5.1.1 / Privacy",
      });
    }
  }

  return findings;
}
