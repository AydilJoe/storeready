import Link from "next/link";
import { notFound } from "next/navigation";
import SetupForm from "@/components/SetupForm";
import { installUrl, serverConfig } from "@/lib/config";
import { reauthOn401, requireSession } from "@/lib/current";
import { detect, type Detection } from "@/lib/detect";
import { GitHub, GitHubError, getRepoInfo, snapshotRepo, type RepoInfo } from "@/lib/github";
import { validRepoName } from "@/lib/input";

const FRAMEWORK: Record<Detection["framework"], string> = {
  next: "Next.js",
  vite: "Vite",
  angular: "Angular",
  "create-react-app": "Create React App",
  "vue-cli": "Vue CLI",
  other: "Web app",
};

export default async function RepoSetup(props: PageProps<"/repos/[owner]/[repo]">) {
  const { owner, repo } = await props.params;
  if (!validRepoName(owner, repo)) notFound();
  const here = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const session = await requireSession(here);
  const gh = new GitHub(session.token);

  let info: RepoInfo;
  let detection: Detection;
  try {
    info = await getRepoInfo(gh, owner, repo);
    detection = detect(await snapshotRepo(gh, owner, repo));
  } catch (e) {
    reauthOn401(e, here);
    if (e instanceof GitHubError && (e.status === 404 || e.status === 403)) {
      return (
        <div className="page">
          <h1>
            {owner}/{repo}
          </h1>
          <div className="card">
            <p>storeduo can&apos;t see this repo. Install the app on it, then come back.</p>
            <a className="button" href={installUrl(serverConfig().appSlug)}>
              Install on GitHub
            </a>
          </div>
        </div>
      );
    }
    throw e;
  }

  return (
    <div className="page">
      <p className="crumbs">
        <Link href="/repos">Your repos</Link> / {owner}
      </p>
      <h1>{repo}</h1>
      <p className="muted">
        {FRAMEWORK[detection.framework]}
        {detection.appId && <> · {detection.appId}</>}
        {detection.version && <> · version {detection.version}</>}
      </p>

      <section>
        <h2>What storeduo found</h2>
        <ul className="findings">
          {detection.findings.map((f) => (
            <li key={f.title} className={f.level}>
              <span className="mark" aria-hidden="true">
                {f.level === "ok" ? "✓" : f.level === "warning" ? "!" : "✕"}
              </span>
              <div>
                <strong>
                  <span className="sr">{f.level === "ok" ? "OK: " : f.level === "warning" ? "Check: " : "Fix first: "}</span>
                  {f.title}
                </strong>
                {f.detail && <p>{f.detail}</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <SetupForm
        owner={owner}
        repo={repo}
        initial={detection.suggested}
        nodeVersions={detection.nodeVersions}
        blocked={detection.findings.some((f) => f.level === "blocker")}
        canPush={info.canPush}
      />
    </div>
  );
}
