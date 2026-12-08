import { NextResponse, type NextRequest } from "next/server";
import { serverConfig } from "@/lib/config";
import { generateFiles } from "@/lib/generate";
import { GitHub, GitHubError, openSetupPullRequest } from "@/lib/github";
import { parseOptions, sameOrigin, validRepoName } from "@/lib/input";
import { pullRequestBody } from "@/lib/pr-body";
import { getSession } from "@/lib/session";

// Opens (or updates) the pull request that adds the release workflow. The
// files are generated here from the submitted options, never taken from the
// browser as-is.
export async function POST(request: NextRequest) {
  const cfg = serverConfig();
  if (!sameOrigin(request, cfg.appUrl)) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in with GitHub first." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { owner?: unknown; repo?: unknown; options?: unknown } | null;
  if (!body || !validRepoName(body.owner, body.repo)) {
    return NextResponse.json({ error: "That isn't a valid repository name." }, { status: 400 });
  }
  const { options, errors } = parseOptions(body.options);
  if (!options) return NextResponse.json({ error: errors.join(" ") }, { status: 400 });

  try {
    const result = await openSetupPullRequest(
      new GitHub(session.token),
      body.owner as string,
      body.repo as string,
      generateFiles(options),
      pullRequestBody(options, cfg.appUrl),
    );
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof GitHubError) {
      if (e.status === 401) return NextResponse.json({ error: "Your GitHub sign-in has expired. Sign in again." }, { status: 401 });
      if (e.status === 403 || e.status === 404 || e.status === 409) {
        return NextResponse.json({ error: explain(e) }, { status: e.status });
      }
    }
    console.error("pull request failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "GitHub didn't accept the pull request. Try again in a minute." }, { status: 502 });
  }
}

function explain(e: GitHubError): string {
  if (e.status === 404) return "storeready can't see this repo. Check the app is installed on it.";
  if (/workflow/i.test(e.message)) {
    return "storeready isn't allowed to add workflow files. Accept the app's updated permissions on GitHub, then try again.";
  }
  return e.message;
}
