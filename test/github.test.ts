import { describe, expect, it } from "vitest";
import { generateFiles, defaultOptions } from "@/lib/generate";
import { GitHub, GitHubError, SETUP_BRANCH, openSetupPullRequest, snapshotRepo } from "@/lib/github";

type Call = { method: string; path: string; body?: unknown };
type Handler = (c: Call) => { status?: number; json?: unknown; text?: string } | undefined;

function fakeGitHub(handler: Handler) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    const call: Call = {
      method: init?.method ?? "GET",
      path: u.pathname + u.search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer ghu_test");
    const r = handler(call) ?? { status: 404, json: { message: "Not Found" } };
    const status = r.status ?? 200;
    return new Response(r.text ?? JSON.stringify(r.json ?? {}), { status });
  }) as typeof fetch;
  return { gh: new GitHub("ghu_test", fetchImpl), calls };
}

const files = generateFiles(defaultOptions());

function repoHandler(over: { canPush?: boolean; size?: number; refExists?: boolean; openPr?: boolean; sameTree?: boolean } = {}): Handler {
  return (c) => {
    const k = `${c.method} ${c.path}`;
    if (k === "GET /repos/friend/app") return { json: { default_branch: "main", permissions: { push: over.canPush ?? true }, size: over.size ?? 10 } };
    if (k === "GET /repos/friend/app/git/ref/heads/main") return { json: { object: { sha: "base" } } };
    if (k === "GET /repos/friend/app/git/commits/base") return { json: { tree: { sha: "tree0" } } };
    if (k === "POST /repos/friend/app/git/trees") return { json: { sha: over.sameTree ? "tree0" : "tree1" } };
    if (k === "POST /repos/friend/app/git/commits") return { json: { sha: "commit1" } };
    if (k === "POST /repos/friend/app/git/refs") return over.refExists ? { status: 422, json: { message: "Reference already exists" } } : { status: 201, json: {} };
    if (k === `PATCH /repos/friend/app/git/refs/heads/${SETUP_BRANCH}`) return { json: {} };
    if (c.method === "GET" && c.path.startsWith("/repos/friend/app/pulls?")) {
      return { json: over.openPr ? [{ number: 7, html_url: "https://github.com/friend/app/pull/7" }] : [] };
    }
    if (k === "POST /repos/friend/app/pulls") return { status: 201, json: { number: 8, html_url: "https://github.com/friend/app/pull/8" } };
    return undefined;
  };
}

describe("openSetupPullRequest", () => {
  it("commits every file on the storeready branch and opens a pull request", async () => {
    const { gh, calls } = fakeGitHub(repoHandler());
    const r = await openSetupPullRequest(gh, "friend", "app", files, "body");
    expect(r).toEqual({ status: "opened", url: "https://github.com/friend/app/pull/8", number: 8 });

    const tree = calls.find((c) => c.path.endsWith("/git/trees"))!.body as { base_tree: string; tree: { path: string; content: string }[] };
    expect(tree.base_tree).toBe("tree0");
    expect(tree.tree.map((t) => t.path)).toEqual(files.map((f) => f.path));
    expect(calls.find((c) => c.path.endsWith("/git/commits") && c.method === "POST")!.body).toMatchObject({ tree: "tree1", parents: ["base"] });
    expect(calls.find((c) => c.path.endsWith("/git/refs"))!.body).toEqual({ ref: `refs/heads/${SETUP_BRANCH}`, sha: "commit1" });
    expect(calls.find((c) => c.method === "POST" && c.path.endsWith("/pulls"))!.body).toMatchObject({ head: SETUP_BRANCH, base: "main", body: "body" });
    // Never writes to the default branch.
    expect(calls.some((c) => c.method !== "GET" && c.path.includes("heads/main"))).toBe(false);
  });

  it("moves the branch and reuses the open pull request", async () => {
    const { gh, calls } = fakeGitHub(repoHandler({ refExists: true, openPr: true }));
    const r = await openSetupPullRequest(gh, "friend", "app", files, "body");
    expect(r).toEqual({ status: "updated", url: "https://github.com/friend/app/pull/7", number: 7 });
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ sha: "commit1", force: true });
    expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/pulls"))).toBe(false);
  });

  it("does nothing when the default branch already has the files", async () => {
    const { gh, calls } = fakeGitHub(repoHandler({ sameTree: true }));
    expect(await openSetupPullRequest(gh, "friend", "app", files, "body")).toEqual({ status: "up-to-date" });
    expect(calls.some((c) => c.path.endsWith("/git/commits") && c.method === "POST")).toBe(false);
  });

  it("refuses an empty repo and a read-only one", async () => {
    await expect(openSetupPullRequest(fakeGitHub(repoHandler({ size: 0 })).gh, "friend", "app", files, "b")).rejects.toMatchObject({ status: 409 });
    await expect(openSetupPullRequest(fakeGitHub(repoHandler({ canPush: false })).gh, "friend", "app", files, "b")).rejects.toMatchObject({ status: 403 });
  });

  it("passes GitHub's errors on", async () => {
    const { gh } = fakeGitHub(() => ({ status: 401, json: { message: "Bad credentials" } }));
    const err = await openSetupPullRequest(gh, "friend", "app", files, "b").catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err).toMatchObject({ status: 401, message: "Bad credentials" });
  });
});

describe("snapshotRepo", () => {
  it("reads only the few files detection needs", async () => {
    const { gh, calls } = fakeGitHub((c) => {
      const p = c.path;
      if (p === "/repos/friend/app/contents/") {
        return { json: [
          { name: "package.json", type: "file" },
          { name: "capacitor.config.ts", type: "file" },
          { name: "next.config.ts", type: "file" },
          { name: "assets", type: "dir" },
          { name: "android", type: "dir" },
          { name: "src", type: "dir" },
        ] };
      }
      if (p === "/repos/friend/app/contents/package.json") return { text: '{"version":"1.0.0"}' };
      if (p === "/repos/friend/app/contents/capacitor.config.ts") return { text: "appId: 'com.friend.app'" };
      if (p === "/repos/friend/app/contents/next.config.ts") return { text: "output: 'export'" };
      if (p === "/repos/friend/app/contents/assets") return { json: [{ name: "icon-only.png", type: "file" }] };
      return undefined;
    });
    const s = await snapshotRepo(gh, "friend", "app");
    expect(s.root).toEqual(["package.json", "capacitor.config.ts", "next.config.ts", "assets/", "android/", "src/"]);
    expect(s.packageJson).toBe('{"version":"1.0.0"}');
    expect(s.capacitorConfig).toEqual({ name: "capacitor.config.ts", text: "appId: 'com.friend.app'" });
    expect(s.nextConfig?.text).toBe("output: 'export'");
    expect(s.assetFiles).toEqual(["icon-only.png"]);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    expect(calls.some((c) => c.path.includes("/src"))).toBe(false);
  });
});
