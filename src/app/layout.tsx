import type { Metadata } from "next";
import Link from "next/link";
import { currentSession } from "@/lib/current";
import "./globals.css";

export const metadata: Metadata = {
  title: "storeready: your Capacitor app on the App Store and Google Play",
  description:
    "storeready adds a release workflow to your GitHub repo. Push a tag, and GitHub builds, signs and uploads your app to TestFlight and Google Play. No Mac needed.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await currentSession();
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand">
            store<span>ready</span>
          </Link>
          <nav>
            {session ? (
              <>
                <Link href="/repos">Your repos</Link>
                <span className="who">{session.login}</span>
                <form action="/api/auth/logout" method="post">
                  <button type="submit" className="link">
                    Sign out
                  </button>
                </form>
              </>
            ) : (
              <a className="button small" href="/api/auth/login">
                Sign in with GitHub
              </a>
            )}
          </nav>
        </header>
        <main>{children}</main>
        <footer className="foot">
          storeready has no database. It never keeps your code or your store keys: they live in your own repo and its
          GitHub Secrets.
        </footer>
      </body>
    </html>
  );
}
