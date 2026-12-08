import { describe, expect, it } from "vitest";
import { defaultOptions } from "@/lib/generate";
import { parseOptions, sameOrigin, validRepoName } from "@/lib/input";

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
  ])("%s/%s → %s", (owner, repo, ok) => {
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

describe("sameOrigin", () => {
  const req = (origin?: string) =>
    new Request("https://storeduo.test/api/x", { method: "POST", headers: origin ? { origin } : {} });

  it("accepts its own origin", () => {
    expect(sameOrigin(req("https://storeduo.test"))).toBe(true);
    expect(sameOrigin(req("https://your-domain.example"), "https://your-domain.example")).toBe(true);
  });

  it("refuses other or missing origins", () => {
    expect(sameOrigin(req("https://evil.example"))).toBe(false);
    expect(sameOrigin(req())).toBe(false);
    expect(sameOrigin(req("https://storeduo.test"), "https://your-domain.example")).toBe(false);
  });
});
