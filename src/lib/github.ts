// A small GitHub REST client acting as the signed-in user. The token is a
// GitHub App user token, so it only reaches repos where the user installed
// storeready, and only with the permissions the app was granted.

import type { RepoSnapshot } from "./detect";
import type { GeneratedFile } from "./generate";

const API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

export class GitHub {
  constructor(
    private token: string,
    private fetchImpl: Fetch = fetch,
  ) {}

  async request<T>(method: string, path: string, body?: unknown, accept = "application/vnd.github+json"): Promise<T> {
    const res = await this.fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: accept,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "storeready",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) {
      let message = res.statusText;
      try {
        const j = (await res.json()) as { message?: string };
        if (j?.message) message = j.message;
      } catch {
        // keep the status text
      }
      throw new GitHubError(res.status, message);
    }
    if (res.status === 204) return undefined as T;
    return (accept.includes("raw") ? await res.text() : await res.json()) as T;
  }

  /** Like request, but a 404 resolves to null. */
  async maybe<T>(method: string, path: string, accept?: string): Promise<T | null> {
    try {
      return await this.request<T>(method, path, undefined, accept);
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return null;
      throw e;
    }
  }
}

const seg = (s: string) => encodeURIComponent(s);
const repoPath = (owner: string, repo: string) => `/repos/${seg(owner)}/${seg(repo)}`;

// ---------------------------------------------------------------------------
// Who and where

export async function getLogin(gh: GitHub): Promise<string> {
  const u = await gh.request<{ login: string }>("GET", "/user");
  return u.login;
}

export interface RepoSummary {
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  canPush: boolean;
}

export async function listInstalledRepos(gh: GitHub): Promise<RepoSummary[]> {
  const { installations } = await gh.request<{ installations: { id: number }[] }>(
    "GET",
    "/user/installations?per_page=100",
  );
  const repos: RepoSummary[] = [];
  for (const inst of installations) {
    for (let page = 1; page <= 10; page++) {
      const r = await gh.request<{
        total_count: number;
        repositories: {
          name: string;
          full_name: string;
          private: boolean;
          owner: { login: string };
          permissions?: { push?: boolean };
        }[];
      }>("GET", `/user/installations/${inst.id}/repositories?per_page=100&page=${page}`);
      for (const x of r.repositories) {
        repos.push({
          owner: x.owner.login,
          name: x.name,
          fullName: x.full_name,
          private: x.private,
          canPush: x.permissions?.push ?? false,
        });
      }
      if (r.repositories.length < 100) break;
    }
  }
  repos.sort((a, b) => a.fullName.localeCompare(b.fullName));
  return repos;
}

// ---------------------------------------------------------------------------
// Reading a repo

interface Entry {
  name: string;
  type: "file" | "dir" | "symlink" | "submodule";
}

async function listDir(gh: GitHub, owner: string, repo: string, path: string): Promise<string[] | undefined> {
  const r = await gh.maybe<Entry[] | Entry>("GET", `${repoPath(owner, repo)}/contents/${path}`);
  if (!r || !Array.isArray(r)) return undefined;
  return r.map((e) => (e.type === "dir" ? `${e.name}/` : e.name));
}

async function readFile(gh: GitHub, owner: string, repo: string, path: string): Promise<string | undefined> {
  const text = await gh.maybe<string>("GET", `${repoPath(owner, repo)}/contents/${path}`, "application/vnd.github.raw+json");
  return text ?? undefined;
}

export interface RepoInfo {
  defaultBranch: string;
  canPush: boolean;
  empty: boolean;
}

export async function getRepoInfo(gh: GitHub, owner: string, repo: string): Promise<RepoInfo> {
  const r = await gh.request<{ default_branch: string; permissions?: { push?: boolean }; size: number }>(
    "GET",
    repoPath(owner, repo),
  );
  return { defaultBranch: r.default_branch, canPush: r.permissions?.push ?? false, empty: r.size === 0 };
}

const CAP_CONFIGS = ["capacitor.config.ts", "capacitor.config.json", "capacitor.config.js", "capacitor.config.mjs"];
const NEXT_CONFIGS = ["next.config.ts", "next.config.mjs", "next.config.js", "next.config.cjs"];

export async function snapshotRepo(gh: GitHub, owner: string, repo: string): Promise<RepoSnapshot> {
  const root = (await listDir(gh, owner, repo, "")) ?? [];
  const has = (n: string) => root.includes(n);
  const snap: RepoSnapshot = { root };

  const capName = CAP_CONFIGS.find(has);
  const nextName = NEXT_CONFIGS.find(has);
  const assetsDir = has("assets/") ? "assets" : has("resources/") ? "resources" : undefined;

  const [pkg, capText, nextText, assetFiles, fastlaneFiles, workflowFiles] = await Promise.all([
    has("package.json") ? readFile(gh, owner, repo, "package.json") : undefined,
    capName ? readFile(gh, owner, repo, capName) : undefined,
    nextName ? readFile(gh, owner, repo, nextName) : undefined,
    assetsDir ? listDir(gh, owner, repo, assetsDir) : undefined,
    has("fastlane/") ? listDir(gh, owner, repo, "fastlane") : undefined,
    has(".github/") ? listDir(gh, owner, repo, ".github/workflows") : undefined,
  ]);
  snap.packageJson = pkg;
  if (capName && capText !== undefined) snap.capacitorConfig = { name: capName, text: capText };
  if (nextName && nextText !== undefined) snap.nextConfig = { name: nextName, text: nextText };
  snap.assetFiles = assetFiles;
  snap.fastlaneFiles = fastlaneFiles;
  snap.workflowFiles = workflowFiles;
  return snap;
}

// ---------------------------------------------------------------------------
// Opening the pull request

export const SETUP_BRANCH = "storeready/setup";

export interface PullRequestResult {
  status: "opened" | "updated" | "up-to-date";
  url?: string;
  number?: number;
}

export async function openSetupPullRequest(
  gh: GitHub,
  owner: string,
  repo: string,
  files: GeneratedFile[],
  body: string,
): Promise<PullRequestResult> {
  const base = repoPath(owner, repo);
  const info = await getRepoInfo(gh, owner, repo);
  if (info.empty) throw new GitHubError(409, "This repo has no commits yet. Push your app first.");
  if (!info.canPush) throw new GitHubError(403, "You need write access to this repo to open a pull request.");

  const ref = await gh.request<{ object: { sha: string } }>(
    "GET",
    `${base}/git/ref/heads/${info.defaultBranch.split("/").map(seg).join("/")}`,
  );
  const baseSha = ref.object.sha;
  const baseCommit = await gh.request<{ tree: { sha: string } }>("GET", `${base}/git/commits/${baseSha}`);

  const tree = await gh.request<{ sha: string }>("POST", `${base}/git/trees`, {
    base_tree: baseCommit.tree.sha,
    tree: files.map((f) => ({ path: f.path, mode: "100644", type: "blob", content: f.content })),
  });
  if (tree.sha === baseCommit.tree.sha) return { status: "up-to-date" };

  const commit = await gh.request<{ sha: string }>("POST", `${base}/git/commits`, {
    message: "Add storeready release workflow\n\nBuilds, signs and uploads the app to Google Play and TestFlight on every v* tag.",
    tree: tree.sha,
    parents: [baseSha],
  });

  // The branch is storeready's own: point it at the new commit, creating it if needed.
  try {
    await gh.request("POST", `${base}/git/refs`, { ref: `refs/heads/${SETUP_BRANCH}`, sha: commit.sha });
  } catch (e) {
    if (!(e instanceof GitHubError && e.status === 422)) throw e;
    await gh.request("PATCH", `${base}/git/refs/heads/${SETUP_BRANCH}`, { sha: commit.sha, force: true });
  }

  const open = await gh.request<{ number: number; html_url: string }[]>(
    "GET",
    `${base}/pulls?state=open&head=${seg(owner)}:${seg(SETUP_BRANCH)}`,
  );
  if (open.length) return { status: "updated", url: open[0].html_url, number: open[0].number };

  const pr = await gh.request<{ number: number; html_url: string }>("POST", `${base}/pulls`, {
    title: "Release to the App Store and Google Play with storeready",
    head: SETUP_BRANCH,
    base: info.defaultBranch,
    body,
  });
  return { status: "opened", url: pr.html_url, number: pr.number };
}
