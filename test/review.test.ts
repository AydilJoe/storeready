import { describe, expect, it } from "vitest";
import { checkStoreReview } from "../src/lib/review.js";

describe("checkStoreReview", () => {
  it("flags website-only, privacy, account deletion, payments, and offline", () => {
    const findings = checkStoreReview({
      kind: "web-build",
      packageJson: JSON.stringify({
        dependencies: {
          "@supabase/supabase-js": "^2",
          stripe: "^17",
        },
      }),
      tree: ["src/App.tsx"],
      sourceSample: "supabase.auth.signInWithPassword(...)",
    });
    expect(findings.map((f) => f.id)).toEqual([
      "website-only",
      "privacy-policy",
      "account-deletion",
      "payments",
      "offline",
    ]);
  });

  it("clears privacy and offline warnings when present", () => {
    const findings = checkStoreReview({
      kind: "capacitor",
      packageJson: JSON.stringify({ dependencies: {} }),
      tree: ["src/pages/privacy.tsx", "public/sw.js"],
    });
    expect(findings).toEqual([]);
  });
});
