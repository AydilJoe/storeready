import { describe, expect, it } from "vitest";
import { defaultOptions } from "../src/lib/generate.js";
import { defaultAppId, defaultAppName, parseCapacitorChoices, parseOptions, validRepoName } from "../src/lib/input.js";

describe("validRepoName", () => {
  it.each([
    ["friend", "my-app", true],
    ["Friend-Co", "app.web_2", true],
    ["-bad", "app", false],
    ["friend", "..", false],
    ["friend", "a/b", false],
    ["friend", "", false],
    ["a".repeat(40), "app", false],
    [1, "app", false],
  ])("%s/%s -> %s", (owner, repo, ok) => {
    expect(validRepoName(owner, repo)).toBe(ok);
  });
});

describe("parseOptions", () => {
  it("keeps only known fields", () => {
    const { options, errors } = parseOptions({ ...defaultOptions(), extra: "x", android: "yes" });
    expect(errors).toEqual([]);
    expect(options).toEqual({ ...defaultOptions(), android: false });
    expect(options).not.toHaveProperty("extra");
  });

  it("rejects bad input", () => {
    expect(parseOptions(null).options).toBeUndefined();
    expect(parseOptions({ ...defaultOptions(), buildCommand: "a\nb" }).options).toBeUndefined();
  });
});

describe("parseCapacitorChoices", () => {
  it("accepts valid choices", () => {
    const { choices, errors } = parseCapacitorChoices({
      appId: "com.acme.demo",
      appName: "Demo App",
      webDir: "dist",
    });
    expect(errors).toEqual([]);
    expect(choices).toEqual({ appId: "com.acme.demo", appName: "Demo App", webDir: "dist" });
  });

  it("rejects placeholder appId and traversal webDir", () => {
    const res = parseCapacitorChoices({ appId: "com.example.demo", appName: "Demo", webDir: "../dist" });
    expect(res.choices).toBeUndefined();
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });
});

describe("defaultAppName & defaultAppId", () => {
  it("derives clean defaults", () => {
    expect(defaultAppName("my-cool_app")).toBe("My Cool App");
    expect(defaultAppName("@org/super-long-name-that-exceeds-thirty-chars").length).toBeLessThanOrEqual(30);
    expect(defaultAppId("Aydil-Joe", "123-app")).toBe("com.aydiljoe.app123app");
  });
});
