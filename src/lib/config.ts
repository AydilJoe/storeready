// Server settings, read when first needed so `next build` works without them.

export interface ServerConfig {
  clientId: string;
  clientSecret: string;
  appSlug: string;
  sessionSecret: string;
  /** Public origin, e.g. https://your-domain.example. Falls back to the request's. */
  appUrl?: string;
}

export class ConfigError extends Error {}

export function serverConfig(): ServerConfig {
  const missing: string[] = [];
  const need = (name: string) => {
    const v = process.env[name]?.trim();
    if (!v) missing.push(name);
    return v ?? "";
  };
  const cfg: ServerConfig = {
    clientId: need("GITHUB_APP_CLIENT_ID"),
    clientSecret: need("GITHUB_APP_CLIENT_SECRET"),
    appSlug: need("GITHUB_APP_SLUG"),
    sessionSecret: need("SESSION_SECRET"),
    appUrl: process.env.APP_URL?.trim().replace(/\/$/, "") || undefined,
  };
  if (missing.length) throw new ConfigError(`Missing environment variables: ${missing.join(", ")}`);
  if (cfg.sessionSecret.length < 32) throw new ConfigError("SESSION_SECRET must be at least 32 characters");
  return cfg;
}

export function installUrl(appSlug: string): string {
  return `https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new`;
}
