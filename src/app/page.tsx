import Link from "next/link";
import { currentSession } from "@/lib/current";

const SIGNIN_ERRORS: Record<string, string> = {
  expired: "The sign-in link expired before you came back. Please sign in again.",
  refused: "GitHub didn't complete the sign-in. Please try again.",
};

export default async function Home(props: PageProps<"/">) {
  const session = await currentSession();
  const params = await props.searchParams;
  const signin = typeof params.signin === "string" ? SIGNIN_ERRORS[params.signin] : undefined;

  return (
    <div className="home">
      {signin && <p className="notice bad">{signin}</p>}

      <section className="hero">
        <h1>Your Capacitor app on the App Store and Google Play. No Mac needed.</h1>
        <p className="lede">
          storeready adds a release workflow to your GitHub repo. Push a version tag, and GitHub builds, signs and
          uploads your app to TestFlight and Google Play.
        </p>
        {session ? (
          <Link className="button" href="/repos">
            Choose a repo
          </Link>
        ) : (
          <a className="button" href="/api/auth/login">
            Sign in with GitHub
          </a>
        )}
      </section>

      <section>
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <strong>Pick your repo.</strong> storeready reads your Capacitor config and package.json, and tells you
            what to fix first, such as a Next.js app without static export.
          </li>
          <li>
            <strong>Review the pull request.</strong> It adds one workflow file, a fastlane Fastfile for iPhone signing
            and Play release notes. Nothing changes until you merge it.
          </li>
          <li>
            <strong>Add your store keys and release.</strong> Save the keys as GitHub Secrets, then{" "}
            <code>npm version 1.2.0 &amp;&amp; git push --follow-tags</code>. Both stores get the build.
          </li>
        </ol>
      </section>

      <section className="split">
        <div>
          <h2>What you need</h2>
          <ul>
            <li>A Capacitor app on GitHub (Next.js with static export, Vite, React, Vue, Angular or plain HTML).</li>
            <li>Apple Developer Program: USD 99 a year.</li>
            <li>Google Play Console: USD 25 once.</li>
          </ul>
        </div>
        <div>
          <h2>What it never does</h2>
          <ul>
            <li>Store your code, your keys or your passwords. There is no database.</li>
            <li>Push to your main branch. Every change arrives as a pull request.</li>
            <li>Build on our machines. Builds run in your own GitHub Actions, free on public repos.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
