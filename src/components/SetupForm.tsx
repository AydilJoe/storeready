"use client";

import { useMemo, useState } from "react";
import {
  buildCommandFor,
  generateFiles,
  validateOptions,
  type GeneratedFile,
  type PackageManager,
  type SetupOptions,
} from "@/lib/generate";

type Result =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "done"; status: "opened" | "updated" | "up-to-date"; url?: string; number?: number }
  | { kind: "error"; message: string; signIn?: boolean };

const PACKAGE_MANAGERS: { value: PackageManager; label: string }[] = [
  { value: "npm", label: "npm" },
  { value: "pnpm", label: "pnpm" },
  { value: "yarn", label: "Yarn 1" },
  { value: "yarn-berry", label: "Yarn 2 or later" },
];

export default function SetupForm(props: {
  owner: string;
  repo: string;
  initial: SetupOptions;
  /** Node.js versions the repo's Capacitor accepts. */
  nodeVersions: SetupOptions["nodeVersion"][];
  blocked: boolean;
  canPush: boolean;
}) {
  const [o, setO] = useState<SetupOptions>(props.initial);
  const [tab, setTab] = useState(0);
  const [result, setResult] = useState<Result>({ kind: "idle" });

  const errors = useMemo(() => validateOptions(o), [o]);
  const files: GeneratedFile[] = useMemo(() => (errors.length ? [] : generateFiles(o)), [o, errors]);
  const shown = files[Math.min(tab, files.length - 1)];

  function set<K extends keyof SetupOptions>(key: K, value: SetupOptions[K]) {
    setO((prev) => ({ ...prev, [key]: value }));
    if (result.kind !== "sending") setResult({ kind: "idle" });
  }

  function setPackageManager(pm: PackageManager) {
    setO((prev) => ({
      ...prev,
      packageManager: pm,
      // Follow the package manager only while the command is still a default one.
      buildCommand: isDefaultBuild(prev.buildCommand) ? buildCommandFor(pm) : prev.buildCommand,
    }));
    setResult({ kind: "idle" });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (errors.length || props.blocked || !props.canPush) return;
    setResult({ kind: "sending" });
    try {
      const res = await fetch("/api/setup/pull-request", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner: props.owner, repo: props.repo, options: o }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setResult({
          kind: "error",
          message: typeof data.error === "string" ? data.error : "Something went wrong. Try again.",
          signIn: res.status === 401,
        });
        return;
      }
      setResult({ kind: "done", status: data.status, url: data.url, number: data.number });
    } catch {
      setResult({ kind: "error", message: "Couldn't reach storeduo. Check your connection and try again." });
    }
  }

  const here = `/repos/${encodeURIComponent(props.owner)}/${encodeURIComponent(props.repo)}`;
  const disabled = props.blocked || !props.canPush || errors.length > 0 || result.kind === "sending";

  return (
    <form className="setup" onSubmit={submit}>
      <section>
        <h2>Set up the release</h2>

        <fieldset>
          <legend>Release to</legend>
          <label className="check">
            <input type="checkbox" checked={o.android} onChange={(e) => set("android", e.target.checked)} />
            Google Play
          </label>
          <label className="check">
            <input type="checkbox" checked={o.ios} onChange={(e) => set("ios", e.target.checked)} />
            App Store (TestFlight)
          </label>
        </fieldset>

        <div className="row">
          <label>
            Package manager
            <select value={o.packageManager} onChange={(e) => setPackageManager(e.target.value as PackageManager)}>
              {PACKAGE_MANAGERS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Node.js
            <select
              value={o.nodeVersion}
              onChange={(e) => set("nodeVersion", e.target.value as SetupOptions["nodeVersion"])}
            >
              {props.nodeVersions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            {props.nodeVersions.length === 1 && (
              <span className="hint">Your Capacitor version needs Node.js {props.nodeVersions[0]}.</span>
            )}
          </label>
        </div>

        <label>
          Build command
          <input
            type="text"
            value={o.buildCommand}
            onChange={(e) => set("buildCommand", e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
          <span className="hint">Builds your web app into the folder Capacitor copies (webDir).</span>
        </label>

        {o.android && (
          <label>
            Play Console default language
            <input
              type="text"
              value={o.playLanguage}
              onChange={(e) => set("playLanguage", e.target.value)}
              spellCheck={false}
              autoComplete="off"
              className="short"
            />
            <span className="hint">Release notes go in this language&apos;s folder. Most apps use en-US.</span>
          </label>
        )}

        <fieldset>
          <legend>Native projects in the repo</legend>
          {o.android && (
            <label className="check">
              <input
                type="checkbox"
                checked={o.androidCommitted}
                onChange={(e) => set("androidCommitted", e.target.checked)}
              />
              The android/ folder is committed
            </label>
          )}
          {o.ios && (
            <label className="check">
              <input type="checkbox" checked={o.iosCommitted} onChange={(e) => set("iosCommitted", e.target.checked)} />
              The ios/ folder is committed
            </label>
          )}
          <span className="hint">
            Committed folders keep your own changes and are synced. Otherwise the build creates them fresh each time.
          </span>
        </fieldset>

        {errors.length > 0 && (
          <ul className="errors" role="alert">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        )}
      </section>

      {files.length > 0 && (
        <section>
          <h2>Files in the pull request</h2>
          <div className="tabs" role="tablist" aria-label="Files">
            {files.map((f, i) => (
              <button
                key={f.path}
                type="button"
                role="tab"
                aria-selected={f === shown}
                className={f === shown ? "on" : undefined}
                onClick={() => setTab(i)}
              >
                {f.path}
              </button>
            ))}
          </div>
          {shown && (
            <pre className="file" role="tabpanel" aria-label={shown.path}>
              <code>{shown.content}</code>
            </pre>
          )}
        </section>
      )}

      <section className="submit">
        {props.blocked && <p className="notice bad">Fix the items marked “Fix first” above, then reload this page.</p>}
        {!props.canPush && <p className="notice bad">You need write access to this repo to open a pull request.</p>}
        <button type="submit" className="button" disabled={disabled}>
          {result.kind === "sending" ? "Opening the pull request…" : "Open pull request"}
        </button>
        <p className="hint">Nothing changes in your repo until you merge it.</p>

        <div aria-live="polite">
          {result.kind === "done" && <Done result={result} />}
          {result.kind === "error" && (
            <p className="notice bad">
              {result.message}{" "}
              {result.signIn && <a href={`/api/auth/login?next=${encodeURIComponent(here)}`}>Sign in again</a>}
            </p>
          )}
        </div>
      </section>
    </form>
  );
}

function Done({ result }: { result: Extract<Result, { kind: "done" }> }) {
  if (result.status === "up-to-date") {
    return <p className="notice good">Your default branch already has these exact files. Nothing to change.</p>;
  }
  return (
    <div className="notice good">
      <p>
        {result.status === "opened" ? "Pull request opened" : "Pull request updated"}:{" "}
        <a href={result.url} target="_blank" rel="noreferrer">
          #{result.number}
        </a>
      </p>
      <p>Its description lists the GitHub Secrets to add and the store steps left. Merge it when you&apos;re ready.</p>
    </div>
  );
}

function isDefaultBuild(cmd: string): boolean {
  return (["npm", "pnpm", "yarn", "yarn-berry"] as PackageManager[]).some((pm) => buildCommandFor(pm) === cmd);
}
