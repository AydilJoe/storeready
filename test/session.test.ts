import { afterEach, describe, expect, it, vi } from "vitest";
import { seal, unseal } from "@/lib/seal";
import { readSession, readState, safeNext, sealSession, sealState } from "@/lib/session";

const SECRET = "a".repeat(40);
const now = () => Math.floor(Date.now() / 1000);

afterEach(() => vi.useRealTimers());

describe("seal", () => {
  it("round-trips a value", async () => {
    const s = await seal({ hello: "world" }, SECRET, "test");
    expect(await unseal(s, SECRET, "test")).toEqual({ hello: "world" });
  });

  it("refuses the wrong secret, the wrong purpose and tampering", async () => {
    const s = await seal({ n: 1 }, SECRET, "test");
    expect(await unseal(s, "b".repeat(40), "test")).toBeNull();
    expect(await unseal(s, SECRET, "other")).toBeNull();
    const flipped = s.slice(0, -2) + (s.at(-2) === "A" ? "B" : "A") + s.at(-1);
    expect(await unseal(flipped, SECRET, "test")).toBeNull();
    expect(await unseal("not-base64!", SECRET, "test")).toBeNull();
    expect(await unseal(undefined, SECRET, "test")).toBeNull();
  });

  it("never seals the same value to the same text", async () => {
    expect(await seal("x", SECRET, "t")).not.toBe(await seal("x", SECRET, "t"));
  });
});

describe("session", () => {
  it("reads back a live session", async () => {
    const s = { token: "ghu_x", login: "friend", exp: now() + 60 };
    expect(await readSession(await sealSession(s, SECRET), SECRET)).toEqual(s);
  });

  it("drops an expired session", async () => {
    const sealed = await sealSession({ token: "ghu_x", login: "friend", exp: now() + 60 }, SECRET);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 120_000);
    expect(await readSession(sealed, SECRET)).toBeNull();
  });

  it("won't take an OAuth state cookie as a session", async () => {
    const state = await sealState({ state: "s", next: "/repos", exp: now() + 60 }, SECRET);
    expect(await readSession(state, SECRET)).toBeNull();
    expect(await readState(state, SECRET)).toMatchObject({ state: "s", next: "/repos" });
  });
});

describe("safeNext", () => {
  it.each([
    [undefined, "/repos"],
    ["", "/repos"],
    ["/repos/a/b", "/repos/a/b"],
    ["https://evil.example", "/repos"],
    ["//evil.example", "/repos"],
    ["/\\evil.example", "/repos"],
    ["repos", "/repos"],
  ])("%s → %s", (input, out) => {
    expect(safeNext(input)).toBe(out);
  });
});
