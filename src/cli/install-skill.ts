// `storeduo install-skill [--global] [--agent claude|cursor|agents|all] [--dir <path>] [--json]`

import { cpSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export type AgentTarget = "claude" | "cursor" | "agents" | "all";

export interface InstallSkillArgs {
  sourceDir: string;
  targetBaseDir: string;
  global: boolean;
  agent: AgentTarget;
  json: boolean;
}

function targetDirsFor(base: string, agent: AgentTarget): string[] {
  const dirs: Record<Exclude<AgentTarget, "all">, string> = {
    claude: join(base, ".claude", "skills", "storeduo"),
    cursor: join(base, ".cursor", "skills", "storeduo"),
    agents: join(base, ".agents", "skills", "storeduo"),
  };
  if (agent === "all") return Object.values(dirs);
  return [dirs[agent]];
}

export function runInstallSkill(args: InstallSkillArgs): number {
  const validAgents: AgentTarget[] = ["claude", "cursor", "agents", "all"];
  if (!validAgents.includes(args.agent)) {
    const msg = `Invalid --agent "${args.agent}". Use one of: claude, cursor, agents, all.`;
    if (args.json) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(`Error: ${msg}`);
    return 2;
  }

  const base = args.global ? homedir() : resolve(args.targetBaseDir);
  const destinations = targetDirsFor(base, args.agent);

  for (const dest of destinations) {
    mkdirSync(dest, { recursive: true });
    cpSync(args.sourceDir, dest, { recursive: true, force: true });
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          installedTo: destinations,
          slashCommands: ["/storeduo", "/storeduo check", "/storeduo init", "/storeduo secrets"],
        },
        null,
        2,
      ),
    );
    return 0;
  }

  console.log("Installed storeduo skill to:");
  for (const dest of destinations) console.log(`  - ${dest}`);
  console.log("\nAvailable slash commands in your AI coding agent:");
  console.log("  /storeduo          Full guided setup (audit -> Capacitor -> GitHub Actions -> secrets)");
  console.log("  /storeduo check    Audit repo and store-review readiness");
  console.log("  /storeduo init     Generate Capacitor config + GitHub Actions workflow + Fastfile");
  console.log("  /storeduo secrets  Walk through store setup and verify GitHub Secrets");
  return 0;
}
