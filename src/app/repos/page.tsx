import Link from "next/link";
import { installUrl, serverConfig } from "@/lib/config";
import { reauthOn401, requireSession } from "@/lib/current";
import { GitHub, listInstalledRepos, type RepoSummary } from "@/lib/github";

export default async function Repos() {
  const session = await requireSession("/repos");
  const cfg = serverConfig();
  let repos: RepoSummary[];
  try {
    repos = await listInstalledRepos(new GitHub(session.token));
  } catch (e) {
    reauthOn401(e, "/repos");
    throw e;
  }
  const install = installUrl(cfg.appSlug);

  return (
    <div className="page">
      <h1>Choose a repo</h1>
      {repos.length === 0 ? (
        <div className="card">
          <p>storeready isn&apos;t installed on any of your repos yet. Install it on the repo that holds your app.</p>
          <a className="button" href={install}>
            Install on GitHub
          </a>
        </div>
      ) : (
        <>
          <ul className="repo-list">
            {repos.map((r) => (
              <li key={r.fullName}>
                <Link href={`/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`}>
                  <span className="repo-name">{r.fullName}</span>
                  <span className="tags">
                    {r.private && <span className="tag">private</span>}
                    {!r.canPush && <span className="tag warn">read only</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="muted">
            Not listed? <a href={install}>Add it to storeready on GitHub</a>.
          </p>
        </>
      )}
    </div>
  );
}
