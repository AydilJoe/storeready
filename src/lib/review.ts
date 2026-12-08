// Pure store-review readiness checks (no I/O).
// Warnings only — never blockers — so users and AI agents know what Apple
// App Review and Google Play review look for before submitting.
// Guideline numbers verified against Apple App Review Guidelines and Google
// Play Developer Program Policies on 2026-12-08.

import type { AppKind } from "./appkind.js";

export interface ReviewFinding {
  id: "website-only" | "privacy-policy" | "account-deletion" | "payments" | "offline";
  title: string;
  detail: string;
  guideline?: string;
}

export interface ReviewInput {
  kind: AppKind;
  packageJson?: string;
  /** Recursive relative paths in the app directory. */
  tree?: string[];
  /** Optional sampled source text for finer auth detection (e.g. supabase auth.*). */
  sourceSample?: string;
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

export function checkStoreReview(input: ReviewInput): ReviewFinding[] {
  const findings: ReviewFinding[] = [];
  const deps = parseDeps(input.packageJson);
  const depNames = Object.keys(deps);
  const tree = input.tree ?? [];

  // 1. Website-only / minimum functionality risk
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
      (!input.sourceSample || /\bauth\./.test(input.sourceSample)));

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
  const hasExternalPayments = depNames.some(
    (d) =>
      d === "stripe" ||
      d.startsWith("@stripe/") ||
      d.startsWith("@paypal/") ||
      d.startsWith("@lemonsqueezy/") ||
      d === "paddle-sdk",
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

  // 5. Offline handling
  const hasOffline = tree.some((p) => /(^|\/)(sw|service-worker|offline)\./i.test(p) || /offline/i.test(p));
  if (!hasOffline) {
    findings.push({
      id: "offline",
      title: "No offline fallback detected",
      detail:
        "Show a friendly offline screen or cached state when the phone has no network connection, rather than a blank error page.",
      guideline: "Apple 2.1 / App Completeness",
    });
  }

  return findings;
}
