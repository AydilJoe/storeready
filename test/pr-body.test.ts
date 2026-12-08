import { describe, expect, it } from "vitest";
import { defaultOptions } from "@/lib/generate";
import { pullRequestBody } from "@/lib/pr-body";

describe("pullRequestBody", () => {
  it("lists every secret the workflow reads", () => {
    const body = pullRequestBody(defaultOptions());
    for (const name of [
      "ANDROID_KEYSTORE_BASE64",
      "ANDROID_KEYSTORE_PASSWORD",
      "ANDROID_KEY_ALIAS",
      "ANDROID_KEY_PASSWORD",
      "PLAY_SERVICE_ACCOUNT_JSON",
      "ASC_KEY_ID",
      "ASC_ISSUER_ID",
      "ASC_KEY_P8",
    ]) {
      expect(body).toContain(name);
    }
  });

  it("only mentions the platforms picked", () => {
    const android = pullRequestBody({ ...defaultOptions(), ios: false });
    expect(android).not.toContain("ASC_KEY_ID");
    expect(android).toContain("12 testers");
    const ios = pullRequestBody({ ...defaultOptions(), android: false });
    expect(ios).not.toContain("PLAY_SERVICE_ACCOUNT_JSON");
    expect(ios).toContain("TestFlight");
  });

  it("links to the site only when it knows the address", () => {
    expect(pullRequestBody(defaultOptions())).toContain("_Opened by storeready._");
    expect(pullRequestBody(defaultOptions(), "https://storeready.example")).toContain("[storeready](https://storeready.example)");
  });
});
